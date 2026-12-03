/**
 * Cron (every minute): poll bus positions for every tracked route, run the pipeline, persist.
 * Also auto-registers configured routes that are not in the DB yet (at most one per run).
 */
import { parseBaselineMode, REGIONS, TUNING, type BaselineMode, type RegionConfig } from './config';
import { emptyModel } from './core/model';
import { step } from './core/pipeline';
import { emptyProfile } from './core/profile';
import { inQuietHours, kstDate, kstMinuteOfDay } from './core/time';
import type { TripRecord } from './core/types';
import { getBlobs, getRoutes, getStates, getStops, invalidateStops, putBlob, putState, segDistances, type RouteRow } from './db';
import type { Env } from './env';
import { getProvider } from './providers';
import { routeNoMatchRank } from './providers/http';

function usageCounter(env: Env, now: number) {
  const counts = new Map<string, number>();
  return {
    onCall: (op: string) => counts.set(op, (counts.get(op) ?? 0) + 1),
    statements: () =>
      [...counts].map(([op, n]) =>
        env.DB.prepare('INSERT INTO usage (day, op, calls) VALUES (?, ?, ?) ON CONFLICT(day, op) DO UPDATE SET calls = calls + excluded.calls').bind(kstDate(now), op, n),
      ),
  };
}

/** register (or refresh) one route number of a region: resolve provider id(s) and load stops */
export async function syncRoute(env: Env, region: RegionConfig, routeNo: string, onCall?: (op: string) => void) {
  const provider = getProvider(env, region, onCall);
  const found = await provider.findRoutes(routeNo);
  const now = Date.now();
  const synced: { id: string; routeNo: string; stops: number }[] = [];
  for (const r of found) {
    const stops = await provider.getStops(r.providerRouteId);
    if (!stops.length) continue;
    const id = `${region.id}:${r.providerRouteId}`;
    const turn = stops.find((s, i) => i > 0 && s.dir != null && stops[i - 1].dir != null && s.dir !== stops[i - 1].dir);
    const stmts = [
      env.DB.prepare(
        `INSERT INTO routes (id, region_id, provider, provider_route_id, route_no, start_stop, end_stop, first_time, last_time, interval_min, turn_ord, active, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET route_no = excluded.route_no, start_stop = excluded.start_stop, end_stop = excluded.end_stop,
           first_time = excluded.first_time, last_time = excluded.last_time, interval_min = excluded.interval_min, turn_ord = excluded.turn_ord, synced_at = excluded.synced_at`,
      ).bind(id, region.id, provider.name, r.providerRouteId, routeNo, r.startStop ?? null, r.endStop ?? null, r.firstTime ?? null, r.lastTime ?? null, r.intervalMin ?? null, turn?.ord ?? null, now),
      env.DB.prepare('DELETE FROM route_stops WHERE route_id = ?').bind(id),
      ...stops.map((s) =>
        env.DB.prepare('INSERT INTO route_stops (route_id, ord, stop_id, name, ars_id, lat, lng) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, s.ord, s.id, s.name, s.arsId ?? null, s.lat, s.lng),
      ),
    ];
    await env.DB.batch(stmts);
    invalidateStops(id);
    synced.push({ id, routeNo: r.routeNo, stops: stops.length });
  }
  return { routeNo, matches: found.map((r) => r.routeNo), synced };
}

export async function runCollector(env: Env, now = Date.now()): Promise<{ polled: number; trips: number; errors: string[] }> {
  const usage = usageCounter(env, now);
  const errors: string[] = [];
  let routes = await getRoutes(env);

  // bootstrap: register configured routes that are missing (one per run keeps subrequests low).
  // A route number that does not resolve is retried at most once an hour.
  const failKey = 'syncfail';
  const fails: Record<string, number> = (await getBlobs(env, [failKey])).get(failKey) ?? {};
  const extra: D1PreparedStatement[] = [];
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
        routes = await getRoutes(env);
      } catch (e) {
        fails[k] = now;
        errors.push(`sync ${missing}: ${(e as Error).message}`);
      }
      extra.push(putBlob(env, failKey, fails, now));
      break;
    }
  }

  // which routes are due this minute (spread calls so the daily budget is never exceeded)
  const activeMin = 24 * 60 - Math.max(...REGIONS.map((r) => (r.quietHours[1] - r.quietHours[0] + 24) % 24)) * 60;
  const intervalMin = Math.max(1, Math.ceil((routes.length * activeMin) / (TUNING.dailyBudgetPerOp * TUNING.budgetSafety)));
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
  const feeds: (Awaited<ReturnType<ReturnType<typeof getProvider>['getBuses']>> | null)[] = [];
  for (const r of due) {
    const region = REGIONS.find((x) => x.id === r.region_id)!;
    let feed = null;
    for (let attempt = 0; attempt < 2 && !feed; attempt++) {
      try {
        if (attempt) await new Promise((res) => setTimeout(res, 1500));
        feed = await getProvider(env, region, usage.onCall).getBuses(r.provider_route_id);
      } catch (e) {
        if (attempt) errors.push(`${r.route_no}: ${(e as Error).message}`);
      }
    }
    feeds.push(feed);
  }

  const stmts: D1PreparedStatement[] = [];
  let tripCount = 0;
  for (let i = 0; i < due.length; i++) {
    const r: RouteRow = due[i];
    const feed = feeds[i];
    if (!feed) continue;
    const region = REGIONS.find((x) => x.id === r.region_id)!;
    const stops = await getStops(env, r.id);
    if (!stops.length) continue;
    const profile = blobs.get(`profile:${r.id}`) ?? emptyProfile();
    const model = blobs.get(`model:${r.id}`) ?? emptyModel();
    const out = step({
      state: states.get(r.id)!,
      profile,
      model,
      feed,
      now,
      segDist: segDistances(stops),
      stopsCount: stops.length,
      nominalSec: region.nominalMinPerStop * 60,
      baselineMode,
    });
    stmts.push(putState(env, r.id, out.state, now));
    if (out.trips.length) {
      tripCount += out.trips.length;
      stmts.push(putBlob(env, `profile:${r.id}`, profile, now), putBlob(env, `model:${r.id}`, model, now));
      stmts.push(...out.trips.map((t) => insertTrip(env, r.id, t)));
    }
  }
  stmts.push(...extra, ...usage.statements(), putBlob(env, 'meta', { lastCollectAt: new Date(now).toISOString(), intervalMin, errors }, now));
  await env.DB.batch(stmts);
  return { polled: due.length, trips: tripCount, errors };
}

/**
 * Mock mode only: replay the last `hours` of simulated time through the pipeline so a fresh local DB
 * already has trip history, a trained model and segment profiles (for demos and app development).
 */
export async function backfillMock(env: Env, hours: number, now = Date.now()) {
  if (env.PROVIDER !== 'mock') throw new Error('backfill is only available with PROVIDER=mock');
  const { mockFeed, mockRoute } = await import('./providers/mock');
  const { emptyRouteState } = await import('./core/types');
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

