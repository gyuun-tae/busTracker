/**
 * Cron (every minute): poll bus positions of the tracked routes, run the pipeline, persist.
 * Also registers routes: the configured (tracked) ones first, then every other route of the region a few
 * per run (stops only; those are polled on demand while someone has them open, see refreshRoute).
 */
import { parseBaselineMode, REGIONS, TUNING, type BaselineMode, type RegionConfig } from './config';
import { emptyModel, type NBModel } from './core/model';
import { step } from './core/pipeline';
import { emptyProfile, type Profile } from './core/profile';
import { inQuietHours, kstDate, kstMinuteOfDay } from './core/time';
import { emptyRouteState, type FeedBus, type RouteState, type TripRecord } from './core/types';
import {
  callsToday,
  getBlobs,
  getRoute,
  getRoutes,
  getStates,
  getStops,
  invalidateStops,
  putBlob,
  putState,
  recordCalls,
  segDistances,
  type RouteRow,
} from './db';
import type { Env } from './env';
import { getProvider } from './providers';
import { routeNoMatchRank } from './providers/http';
import type { ProviderRoute, ProviderStop } from './providers/types';

/** TAGO operation that returns bus positions (shared by the cron and on-demand refreshes) */
export const POS_OP = 'getRouteAcctoBusLcList';
/** other routes registered per cron run (one stop-list call each) */
const SYNC_PER_RUN = 8;

function usageCounter(env: Env, now: number) {
  const counts = new Map<string, number>();
  return {
    onCall: (op: string) => counts.set(op, (counts.get(op) ?? 0) + 1),
    statements: () => [...counts].map(([op, n]) => recordCalls(env, kstDate(now), op, n)),
  };
}

const regionOf = (id: string) => REGIONS.find((r) => r.id === id) ?? REGIONS[0];

function upsertRoute(env: Env, region: RegionConfig, provider: string, r: ProviderRoute, stops: ProviderStop[], tracked: boolean, now: number) {
  const id = `${region.id}:${r.providerRouteId}`;
  const turn = stops.find((s, i) => i > 0 && s.dir != null && stops[i - 1].dir != null && s.dir !== stops[i - 1].dir);
  return {
    id,
    stmts: [
      env.DB.prepare(
        `INSERT INTO routes (id, region_id, provider, provider_route_id, route_no, start_stop, end_stop, first_time, last_time, interval_min, turn_ord, active, tracked, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET route_no = excluded.route_no, start_stop = excluded.start_stop, end_stop = excluded.end_stop,
           first_time = excluded.first_time, last_time = excluded.last_time, interval_min = COALESCE(excluded.interval_min, routes.interval_min),
           turn_ord = excluded.turn_ord, tracked = MAX(routes.tracked, excluded.tracked), synced_at = excluded.synced_at`,
      ).bind(id, region.id, provider, r.providerRouteId, r.routeNo, r.startStop ?? null, r.endStop ?? null, r.firstTime ?? null, r.lastTime ?? null, r.intervalMin ?? null, turn?.ord ?? null, tracked ? 1 : 0, now),
      env.DB.prepare('DELETE FROM route_stops WHERE route_id = ?').bind(id),
      ...stops.map((s) =>
        env.DB.prepare('INSERT INTO route_stops (route_id, ord, stop_id, name, ars_id, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, s.ord, s.id, s.name, s.arsId ?? null, s.lat, s.lng),
      ),
    ],
  };
}

/** register (or refresh) one route number of a region as a tracked route: resolve provider id(s) and load stops */
export async function syncRoute(env: Env, region: RegionConfig, routeNo: string, onCall?: (op: string) => void) {
  const provider = getProvider(env, region, onCall);
  const found = await provider.findRoutes(routeNo);
  const now = Date.now();
  const synced: { id: string; routeNo: string; stops: number }[] = [];
  for (const r of found) {
    const stops = await provider.getStops(r.providerRouteId);
    if (!stops.length) continue;
    const { id, stmts } = upsertRoute(env, region, provider.name, r, stops, true, now);
    await env.DB.batch(stmts);
    await env.DB.prepare('UPDATE routes SET tracked = 1 WHERE id = ?').bind(id).run();
    invalidateStops(id);
    synced.push({ id, routeNo: r.routeNo, stops: stops.length });
  }
  return { routeNo, matches: found.map((r) => r.routeNo), synced };
}

/** register a few not-yet-known routes of the region (untracked). The route list itself is refreshed daily. */
async function syncOtherRoutes(env: Env, region: RegionConfig, known: Set<string>, fails: Record<string, number>, onCall: (op: string) => void, now: number, errors: string[]) {
  const provider = getProvider(env, region, onCall);
  if (!provider.listRoutes) return;
  const key = `routelist:${region.id}`;
  let list: { at: number; routes: ProviderRoute[] } | undefined = (await getBlobs(env, [key])).get(key);
  if (!list || now - list.at > 86_400_000) {
    try {
      const routes = await provider.listRoutes();
      // an empty answer is a source hiccup, not "no routes": keep the old list and retry next run
      if (!routes.length) throw new Error('empty route list');
      list = { at: now, routes };
      await putBlob(env, key, list, now).run();
    } catch (e) {
      errors.push(`route list: ${(e as Error).message}`);
      if (!list) return;
    }
  }
  const todo = list.routes.filter((r) => !known.has(`${region.id}:${r.providerRouteId}`) && now - (fails[`id:${r.providerRouteId}`] ?? 0) > 3600_000).slice(0, SYNC_PER_RUN);
  for (const r of todo) {
    try {
      await new Promise((res) => setTimeout(res, 300)); // gentle on TAGO's session pool
      const stops = await provider.getStops(r.providerRouteId);
      if (!stops.length) {
        fails[`id:${r.providerRouteId}`] = now;
        continue;
      }
      await env.DB.batch(upsertRoute(env, region, provider.name, r, stops, false, now).stmts);
      delete fails[`id:${r.providerRouteId}`];
    } catch (e) {
      fails[`id:${r.providerRouteId}`] = now;
      errors.push(`sync ${r.routeNo}: ${(e as Error).message}`);
    }
  }
}

/** run one poll of a route through the pipeline; returns the statements that persist it */
async function pipelineStatements(env: Env, r: RouteRow, feed: FeedBus[], state: RouteState, profile: Profile, model: NBModel, now: number, baselineMode: BaselineMode) {
  const stops = await getStops(env, r.id);
  if (!stops.length) return { stmts: [] as D1PreparedStatement[], trips: 0 };
  const region = regionOf(r.region_id);
  const base = { profile, model, now, segDist: segDistances(stops), stopsCount: stops.length, nominalSec: region.nominalMinPerStop * 60, baselineMode };
  const trips: TripRecord[] = [];
  // an on-demand route may not have been polled for hours: close the old trips first, then start fresh
  if (state.updatedAt && now - state.updatedAt > TUNING.vanishMs) {
    const closed = step({ ...base, state, feed: [] });
    trips.push(...closed.trips);
    state = { ...emptyRouteState(), recent: closed.state.recent };
  }
  const out = step({ ...base, state, feed });
  trips.push(...out.trips);
  const stmts = [putState(env, r.id, out.state, now)];
  if (trips.length) {
    stmts.push(putBlob(env, `profile:${r.id}`, profile, now), putBlob(env, `model:${r.id}`, model, now));
    stmts.push(...trips.map((t) => insertTrip(env, r.id, t)));
  }
  return { stmts, trips: trips.length };
}

/** minutes until the region's quiet hours start (the rest of today's polling) */
function activeMinutesLeft(now: number): number {
  const q0 = Math.min(...REGIONS.map((r) => r.quietHours[0])) * 60;
  return Math.max(1, (q0 - kstMinuteOfDay(now) + 1440) % 1440);
}

export async function runCollector(env: Env, now = Date.now()): Promise<{ polled: number; trips: number; errors: string[] }> {
  const usage = usageCounter(env, now);
  const errors: string[] = [];
  let routes = await getRoutes(env, { trackedOnly: true });

  // bootstrap: register configured routes that are missing (one per run keeps subrequests low).
  // A route number that does not resolve is retried at most once an hour.
  const failKey = 'syncfail';
  const fails: Record<string, number> = (await getBlobs(env, [failKey])).get(failKey) ?? {};
  const extra: D1PreparedStatement[] = [];
  let bootstrapped = false;
  for (const region of REGIONS) {
    // providers may store a configured number differently ('788' -> '마을788', '7' -> '07'), so match loosely
    const have = routes.filter((r) => r.region_id === region.id).map((r) => r.route_no);
    const missing = region.trackedRouteNos.find(
      (no) => !have.some((h) => routeNoMatchRank(no, h) >= 0) && now - (fails[`${region.id}:${no}`] ?? 0) > 3600_000,
    );
    if (missing) {
      const k = `${region.id}:${missing}`;
      try {
        const res = await syncRoute(env, region, missing, usage.onCall);
        if (res.synced.length) delete fails[k];
        else fails[k] = now;
        routes = await getRoutes(env, { trackedOnly: true });
      } catch (e) {
        fails[k] = now;
        errors.push(`sync ${missing}: ${(e as Error).message}`);
      }
      bootstrapped = true;
      break;
    }
  }
  // then every other route of the region, a few per run
  if (!bootstrapped) {
    const known = new Set((await getRoutes(env, { activeOnly: false })).map((r) => r.id));
    for (const region of REGIONS) await syncOtherRoutes(env, region, known, fails, usage.onCall, now, errors);
  }
  extra.push(putBlob(env, failKey, fails, now));

  // which routes are due this minute. On-demand refreshes share the position quota, so spread what is left
  // of today's budget over the rest of the day (1 = every minute; it only grows if on-demand use was heavy)
  const used = await callsToday(env, POS_OP, kstDate(now));
  const left = TUNING.dailyBudgetPerOp * TUNING.budgetSafety - used;
  const intervalMin = Math.max(1, Math.ceil((routes.length * activeMinutesLeft(now)) / Math.max(1, left)));
  const due = routes.filter((r, i) => {
    const region = REGIONS.find((x) => x.id === r.region_id);
    if (!region || inQuietHours(now, region.quietHours)) return false;
    return (kstMinuteOfDay(now) + i) % intervalMin === 0;
  });
  if (!due.length) {
    await env.DB.batch([...extra, ...usage.statements(), putBlob(env, 'meta', { lastCollectAt: new Date(now).toISOString(), intervalMin, errors }, now)]);
    return { polled: 0, trips: 0, errors };
  }

  const ids = due.map((r) => r.id);
  const [states, blobs] = await Promise.all([getStates(env, ids), getBlobs(env, ids.flatMap((id) => [`profile:${id}`, `model:${id}`]))]);
  const baselineMode: BaselineMode = parseBaselineMode(env.BASELINE_MODE);

  // one route at a time with one retry: TAGO answers "가용한 세션이 존재하지 않습니다 (30/30)" when its
  // connection pool is full, which parallel requests make more likely
  const stmts: D1PreparedStatement[] = [];
  let tripCount = 0;
  for (const r of due) {
    const region = regionOf(r.region_id);
    let feed: FeedBus[] | null = null;
    for (let attempt = 0; attempt < 2 && !feed; attempt++) {
      try {
        if (attempt) await new Promise((res) => setTimeout(res, 1500));
        feed = await getProvider(env, region, usage.onCall).getBuses(r.provider_route_id);
      } catch (e) {
        if (attempt) errors.push(`${r.route_no}: ${(e as Error).message}`);
      }
    }
    if (!feed) continue;
    const out = await pipelineStatements(env, r, feed, states.get(r.id)!, blobs.get(`profile:${r.id}`) ?? emptyProfile(), blobs.get(`model:${r.id}`) ?? emptyModel(), now, baselineMode);
    stmts.push(...out.stmts);
    tripCount += out.trips;
  }
  stmts.push(...extra, ...usage.statements(), putBlob(env, 'meta', { lastCollectAt: new Date(now).toISOString(), intervalMin, errors }, now));
  await env.DB.batch(stmts);
  return { polled: due.length, trips: tripCount, errors };
}

/**
 * On-demand poll of one route while someone has it open (the app asks every minute, or on 새로고침).
 * Polls only when the stored snapshot is older than the limit, and never past today's position quota.
 * Tracked routes are left to the cron unless the cron fell behind.
 */
export async function refreshRoute(env: Env, routeId: string, force: boolean, now = Date.now()): Promise<boolean> {
  const r = await getRoute(env, routeId);
  if (!r || !r.active) return false;
  const state = (await getStates(env, [routeId])).get(routeId)!;
  const age = now - (state.updatedAt ?? 0);
  const minAge = r.tracked ? 90_000 : force ? 15_000 : 55_000;
  if (age < minAge) return false;
  const region = regionOf(r.region_id);
  if (inQuietHours(now, region.quietHours)) return false;
  if ((await callsToday(env, POS_OP, kstDate(now))) >= TUNING.dailyBudgetPerOp * TUNING.onDemandStop) return false;
  const usage = usageCounter(env, now);
  const feed = await getProvider(env, region, usage.onCall).getBuses(r.provider_route_id);
  const blobs = await getBlobs(env, [`profile:${routeId}`, `model:${routeId}`]);
  const out = await pipelineStatements(env, r, feed, state, blobs.get(`profile:${routeId}`) ?? emptyProfile(), blobs.get(`model:${routeId}`) ?? emptyModel(), now, parseBaselineMode(env.BASELINE_MODE));
  await env.DB.batch([...out.stmts, ...usage.statements()]);
  return true;
}

/**
 * Mock mode only: replay the last `hours` of simulated time through the pipeline so a fresh local DB
 * already has trip history, a trained model and segment profiles (for demos and app development).
 */
export async function backfillMock(env: Env, hours: number, now = Date.now()) {
  if (env.PROVIDER !== 'mock') throw new Error('backfill is only available with PROVIDER=mock');
  const { mockFeed, mockRoute } = await import('./providers/mock');
  const routes = await getRoutes(env);
  const end = Math.floor(now / 60_000) * 60_000;
  const result: Record<string, number> = {};
  for (const r of routes) {
    const region = REGIONS.find((x) => x.id === r.region_id)!;
    const stops = await getStops(env, r.id);
    const m = mockRoute(r.route_no);
    let state = emptyRouteState();
    const profile = emptyProfile();
    const model = emptyModel();
    const trips: TripRecord[] = [];
    for (let t = end - hours * 3600_000; t <= end; t += 60_000) {
      if (inQuietHours(t, region.quietHours)) continue;
      const out = step({
        state,
        profile,
        model,
        feed: mockFeed(m, t),
        now: t,
        segDist: segDistances(stops),
        stopsCount: stops.length,
        nominalSec: region.nominalMinPerStop * 60,
        baselineMode: parseBaselineMode(env.BASELINE_MODE),
      });
      state = out.state;
      trips.push(...out.trips);
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM trips WHERE route_id = ?').bind(r.id),
      putState(env, r.id, state, end),
      putBlob(env, `profile:${r.id}`, profile, end),
      putBlob(env, `model:${r.id}`, model, end),
    ]);
    for (let i = 0; i < trips.length; i += 200) await env.DB.batch(trips.slice(i, i + 200).map((t) => insertTrip(env, r.id, t)));
    result[r.route_no] = trips.length;
  }
  return { hours, trips: result };
}

function insertTrip(env: Env, routeId: string, t: TripRecord) {
  return env.DB.prepare(
    `INSERT INTO trips (route_id, vehicle_no, start_ts, end_ts, day_type, start_hour, start_ord, n_segs, actual_sec, baseline_sec, nominal_sec,
       deviation_sec, pace_ratio, label, predicted_label, features, segs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    routeId,
    t.vehicleNo,
    t.startTs,
    t.endTs,
    t.feats.day,
    t.feats.hour,
    t.startOrd,
    t.segs.length,
    t.actualSec,
    t.baselineSec,
    t.nominalSec,
    t.deviationSec,
    t.paceRatio,
    t.label,
    t.predictedLabel,
    JSON.stringify(t.feats),
    JSON.stringify(t.segs),
  );
}

