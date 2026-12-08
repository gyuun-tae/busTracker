import type {
  Arrival,
  Health,
  LabelInfo,
  LiveBus,
  ModelQuality,
  RegionInfo,
  RouteDetail,
  RouteLive,
  RouteStats,
  RouteSummary,
  StopArrivals,
  StopSearchResult,
} from './api-types';
import { parseBaselineMode, REGIONS, TUNING, type BaselineMode } from './config';
import { bisEtaSec, makeBisContext } from './core/bis';
import { congestedSegments, etaSec, makeEtaContext } from './core/eta';
import { argmax, predict, type NBModel, type Probs } from './core/model';
import { featuresAt } from './core/pipeline';
import { profileEntries, profileSegmentDailyMean } from './core/profile';
import { makeBaseline, measure } from './core/punctuality';
import { dayType, kstDate, kstHour } from './core/time';
import type { VehicleState } from './core/types';
import { refreshRoute } from './collector';
import { callsToday, getBlobs, getRoutes, loadRouteContext, recordCalls, type RouteContext, type RouteRow } from './db';
import { getProvider } from './providers';
import type { ProviderArrival } from './providers/types';
import type { Env } from './env';

const regionOf = (id: string) => REGIONS.find((r) => r.id === id) ?? REGIONS[0];
const baselineMode = (env: Env): BaselineMode => parseBaselineMode(env.BASELINE_MODE);

function summary(r: RouteRow): RouteSummary {
  return {
    id: r.id,
    regionId: r.region_id,
    routeNo: r.route_no,
    startStop: r.start_stop ?? undefined,
    endStop: r.end_stop ?? undefined,
    firstTime: r.first_time ?? undefined,
    lastTime: r.last_time ?? undefined,
    intervalMin: r.interval_min ?? undefined,
    tracked: !!r.tracked,
  };
}

function quality(m: NBModel): ModelQuality {
  return {
    trainedTrips: m.n,
    evaluatedTrips: m.eval.n,
    accuracy: m.eval.n ? Math.round((m.eval.correct / m.eval.n) * 1000) / 1000 : null,
    baselineAccuracy: m.eval.n ? Math.round((m.eval.majorityCorrect / m.eval.n) * 1000) / 1000 : null,
  };
}

/** live buses = vehicles present in the latest snapshot, if that snapshot is recent */
function liveVehicles(ctx: RouteContext, now: number): [string, VehicleState][] {
  const s = ctx.state;
  if (!s.updatedAt || now - s.updatedAt > 10 * 60_000) return [];
  return Object.entries(s.vehicles).filter(([, v]) => v.lastSeen === s.updatedAt);
}

function labelFor(env: Env, ctx: RouteContext, no: string, v: VehicleState, now: number): { info: LabelInfo; probs: Probs | null } {
  const region = regionOf(ctx.route.region_id);
  const feats = v.feats ?? featuresAt(ctx.state, no, now);
  const probs = predict(ctx.model, feats, TUNING.modelMinTrips);
  if (v.segs.length >= TUNING.labelMinSegs) {
    const mode = baselineMode(env);
    const m = measure(v.segs, makeBaseline(mode, region.nominalMinPerStop * 60, ctx.profile, ctx.state.recent))!;
    return {
      info: {
        label: m.label,
        source: 'observed',
        deviationSec: m.deviationSec,
        paceRatio: m.paceRatio,
        sampleSegments: m.sampleSegments,
        actualSec: m.actualSec,
        baselineSec: m.baselineSec,
        baselineMode: mode,
        nominalMinPerStop: region.nominalMinPerStop,
        probs: probs ?? undefined,
      },
      probs,
    };
  }
  if (probs) return { info: { label: argmax(probs), source: 'predicted', probs }, probs };
  return { info: { label: null, source: 'none' }, probs: null };
}

export async function health(env: Env): Promise<Health> {
  const routes = await getRoutes(env);
  const [meta, usage, trips, models] = await Promise.all([
    getBlobs(env, ['meta']).then((m) => m.get('meta')),
    env.DB.prepare('SELECT op, calls FROM usage WHERE day = ?').bind(kstDate(Date.now())).all<{ op: string; calls: number }>(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM trips').first<{ n: number }>(),
    getBlobs(env, routes.filter((r) => r.tracked).map((r) => `model:${r.id}`)),
  ]);
  const maxOp = Math.max(0, ...usage.results.map((u) => u.calls));
  const agg = [...models.values()].reduce(
    (a: NBModel['eval'] & { n0: number }, m: NBModel) => ({ ...a, n0: a.n0 + m.n, n: a.n + m.eval.n, correct: a.correct + m.eval.correct, majorityCorrect: a.majorityCorrect + m.eval.majorityCorrect }),
    { n0: 0, n: 0, correct: 0, majorityCorrect: 0, confusion: {} },
  );
  return {
    ok: !(meta?.errors?.length),
    provider: (env.PROVIDER || REGIONS[0].provider) as Health['provider'],
    lastCollectAt: meta?.lastCollectAt ?? null,
    callsToday: maxOp,
    dailyBudget: TUNING.dailyBudgetPerOp,
    trackedRoutes: routes.filter((r) => r.tracked).length,
    allRoutes: routes.length,
    tripsRecorded: trips?.n ?? 0,
    baselineMode: baselineMode(env),
    errors: meta?.errors ?? [],
    model: {
      trainedTrips: agg.n0,
      evaluatedTrips: agg.n,
      accuracy: agg.n ? Math.round((agg.correct / agg.n) * 1000) / 1000 : null,
      baselineAccuracy: agg.n ? Math.round((agg.majorityCorrect / agg.n) * 1000) / 1000 : null,
    },
  };
}

export async function regions(env: Env): Promise<RegionInfo[]> {
  const routes = await getRoutes(env);
  return REGIONS.map((r) => ({
    id: r.id,
    name: r.name,
    center: r.center,
    nominalMinPerStop: r.nominalMinPerStop,
    routes: routes
      .filter((x) => x.region_id === r.id)
      .sort((a, b) => b.tracked - a.tracked || a.route_no.localeCompare(b.route_no, 'ko', { numeric: true }))
      .map(summary),
  }));
}

export async function routeDetail(env: Env, id: string): Promise<RouteDetail | null> {
  const ctx = await loadRouteContext(env, id);
  if (!ctx) return null;
  return { ...summary(ctx.route), stops: ctx.stops, turnOrd: ctx.route.turn_ord ?? undefined };
}

/** live buses of a route; polls the source first if the snapshot is stale (someone has the route open) */
export async function routeLive(env: Env, id: string, force = false, now = Date.now()): Promise<RouteLive | null> {
  let error: string | undefined;
  try {
    await refreshRoute(env, id, force, now);
  } catch (e) {
    error = (e as Error).message;
  }
  const ctx = await loadRouteContext(env, id);
  if (!ctx) return null;
  const region = regionOf(ctx.route.region_id);
  const etaCtx = makeEtaContext(now, region.nominalMinPerStop * 60, ctx.profile, ctx.state.recent);
  const byOrd = new Map(ctx.stops.map((s) => [s.ord, s]));
  const buses: LiveBus[] = liveVehicles(ctx, now).map(([no, v]) => {
    const stop = byOrd.get(v.ord);
    return {
      vehicleNo: no,
      ord: v.ord,
      stopId: v.stopId,
      stopName: stop?.name ?? '',
      lat: v.lat ?? stop?.lat ?? 0,
      lng: v.lng ?? stop?.lng ?? 0,
      atStopSinceSec: v.arrivedAt != null ? Math.max(0, Math.round((now - v.arrivedAt) / 1000)) : 0,
      lowFloor: v.lowFloor,
      punctuality: labelFor(env, ctx, no, v, now).info,
    };
  });
  return {
    routeId: id,
    tracked: !!ctx.route.tracked,
    error,
    updatedAt: new Date(ctx.state.updatedAt ?? now).toISOString(),
    buses: buses.sort((a, b) => a.ord - b.ord),
    congestedSegments: congestedSegments(etaCtx),
  };
}

export async function searchStops(env: Env, q: string): Promise<StopSearchResult[]> {
  const term = q.trim();
  if (!term) return [];
  const rows = (
    await env.DB.prepare(
      `SELECT s.stop_id, s.name, s.ars_id, s.lat, s.lng, s.ord, s.route_id, r.route_no, n.name AS next_name
       FROM route_stops s JOIN routes r ON r.id = s.route_id
       LEFT JOIN route_stops n ON n.route_id = s.route_id AND n.ord = s.ord + 1
       WHERE r.active = 1 AND (s.name LIKE ? OR s.ars_id = ?) ORDER BY s.name LIMIT 1500`,
    )
      .bind(`%${term}%`, term)
      .all<StopRouteRow & { stop_id: string; route_no: string }>()
  ).results;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.stop_id, [...(groups.get(r.stop_id) ?? []), r]);
  return [...groups.values()].slice(0, 50).map((g) => {
    const r = g[0];
    return {
      id: r.stop_id,
      name: r.name,
      arsId: r.ars_id ?? undefined,
      direction: directionOf(g),
      lat: r.lat,
      lng: r.lng,
      routes: g.map((x) => ({ routeId: x.route_id, routeNo: x.route_no, ord: x.ord })),
    };
  });
}

type StopRouteRow = { route_id: string; ord: number; name: string; ars_id: string | null; lat: number; lng: number; next_name: string | null };

/** the next stop most routes go to from this stop; "○○ 방면" in Korean bus apps */
function directionOf(rows: StopRouteRow[]): string | undefined {
  const votes = new Map<string, number>();
  for (const r of rows) if (r.next_name && r.next_name !== r.name) votes.set(r.next_name, (votes.get(r.next_name) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// BIS arrival answers per stop, cached per isolate (the app asks every minute; 새로고침 may ask sooner)
const ARRIVAL_OP = 'getSttnAcctoArvlPrearngeInfoList';
const arrivalCache = new Map<string, { at: number; list: ProviderArrival[] }>();
let arrivalDownUntil = 0;
let arrivalDownMsg = '';

async function bisArrivals(env: Env, regionId: string, stopId: string, force: boolean, now: number): Promise<ProviderArrival[]> {
  const hit = arrivalCache.get(stopId);
  if (hit && now - hit.at < (force ? 15_000 : 55_000)) return hit.list;
  const day = kstDate(now);
  if ((await callsToday(env, ARRIVAL_OP, day)) >= TUNING.dailyBudgetPerOp * TUNING.onDemandStop) return hit?.list ?? [];
  const provider = getProvider(env, regionOf(regionId));
  if (!provider.getStopArrivals) return [];
  // a failing service (e.g. not activated for this key yet) is retried at most every 10 minutes per isolate
  if (arrivalDownUntil > now) throw new Error(arrivalDownMsg);
  let list: ProviderArrival[];
  try {
    list = await provider.getStopArrivals(stopId);
  } catch (e) {
    arrivalDownUntil = now + 10 * 60_000;
    arrivalDownMsg = (e as Error).message;
    throw e;
  } finally {
    // usage bookkeeping must not hide the answer (e.g. when D1 writes are temporarily refused)
    await recordCalls(env, day, ARRIVAL_OP, 1).run().catch(() => undefined);
  }
  arrivalCache.set(stopId, { at: now, list });
  if (arrivalCache.size > 500) arrivalCache.delete(arrivalCache.keys().next().value!);
  return list;
}

type StopRow = StopRouteRow & { route_no: string; region_id: string; provider_route_id: string; tracked: number; state_at: number | null };

/**
 * Arrivals at a stop for every route that serves it.
 *  - routes with a fresh snapshot (tracked ones, or ones someone has open): our own ETA + 빠름/정시/늦음
 *  - the others: the BIS prediction (what regular bus apps show), one TAGO call for the whole stop
 */
export async function stopArrivals(env: Env, stopId: string, force = false, now = Date.now()): Promise<StopArrivals | null> {
  const rows = (
    await env.DB.prepare(
      `SELECT s.route_id, s.ord, s.name, s.ars_id, s.lat, s.lng, n.name AS next_name, r.route_no, r.region_id, r.provider_route_id, r.tracked,
              st.updated_at AS state_at
       FROM route_stops s JOIN routes r ON r.id = s.route_id
       LEFT JOIN route_stops n ON n.route_id = s.route_id AND n.ord = s.ord + 1
       LEFT JOIN route_state st ON st.route_id = s.route_id
       WHERE r.active = 1 AND s.stop_id = ?`,
    )
      .bind(stopId)
      .all<StopRow>()
  ).results;
  if (!rows.length) return null;
  const fresh = (r: StopRow) => r.state_at != null && now - r.state_at < 3 * 60_000;
  const arrivals: Arrival[] = [];
  const ctxs = new Map<string, RouteContext | null>();
  for (const row of rows.filter(fresh)) {
    if (!ctxs.has(row.route_id)) ctxs.set(row.route_id, await loadRouteContext(env, row.route_id));
    const ctx = ctxs.get(row.route_id);
    if (!ctx) continue;
    const region = regionOf(ctx.route.region_id);
    const nominal = region.nominalMinPerStop * 60;
    const etaCtx = makeEtaContext(now, nominal, ctx.profile, ctx.state.recent);
    const bisCtx = makeBisContext(ctx.state.recent, ctx.profile, nominal);
    const upcoming = liveVehicles(ctx, now)
      .filter(([, v]) => v.ord < row.ord && row.ord - v.ord <= 60)
      .map(([no, v]) => {
        const { info, probs } = labelFor(env, ctx, no, v, now);
        const stopsAway = row.ord - v.ord;
        return {
          routeId: ctx.route.id,
          routeNo: ctx.route.route_no,
          vehicleNo: no,
          busOrd: v.ord,
          stopsAway,
          etaSec: etaSec(etaCtx, v, row.ord, probs),
          baselineEtaSec: bisEtaSec(bisCtx, v, row.ord, now),
          nominalEtaSec: stopsAway * nominal,
          analyzed: true,
          punctuality: info,
        } satisfies Arrival;
      })
      .sort((a, b) => a.etaSec - b.etaSec)
      .slice(0, 3);
    arrivals.push(...upcoming);
  }

  let error: string | undefined;
  const others = rows.filter((r) => !fresh(r));
  if (others.length) {
    const byProviderId = new Map(others.map((r) => [r.provider_route_id, r]));
    try {
      const list = await bisArrivals(env, others[0].region_id, stopId, force, now);
      const seen = new Map<string, number>();
      for (const a of list.sort((x, y) => x.etaSec - y.etaSec)) {
        const row = byProviderId.get(a.providerRouteId);
        if (!row) continue;
        const k = (seen.get(row.route_id) ?? 0) + 1;
        seen.set(row.route_id, k);
        const nominal = regionOf(row.region_id).nominalMinPerStop * 60;
        arrivals.push({
          routeId: row.route_id,
          routeNo: row.route_no,
          vehicleNo: `${row.route_id}#${k}`,
          busOrd: Math.max(1, row.ord - a.stopsAway),
          stopsAway: a.stopsAway,
          etaSec: a.etaSec,
          baselineEtaSec: a.etaSec,
          nominalEtaSec: a.stopsAway * nominal,
          analyzed: false,
          punctuality: { label: null, source: 'none' },
        });
      }
    } catch (e) {
      error = (e as Error).message;
    }
  }

  const s = rows[0];
  const routes = new Map(rows.map((r) => [r.route_id, { routeId: r.route_id, routeNo: r.route_no, tracked: !!r.tracked }]));
  return {
    stop: { id: stopId, name: s.name, arsId: s.ars_id ?? undefined, direction: directionOf(rows), lat: s.lat, lng: s.lng },
    updatedAt: new Date(now).toISOString(),
    error,
    routes: [...routes.values()].sort((a, b) => a.routeNo.localeCompare(b.routeNo, 'ko', { numeric: true })),
    arrivals: arrivals.sort((a, b) => a.etaSec - b.etaSec),
  };
}

export async function routeStats(env: Env, id: string, now = Date.now()): Promise<RouteStats | null> {
  const ctx = await loadRouteContext(env, id);
  if (!ctx) return null;
  const since = now - 30 * 86_400_000;
  const [byLabel, byHour, byVehicle, perStop] = await Promise.all([
    env.DB.prepare('SELECT label, COUNT(*) AS n FROM trips WHERE route_id = ? AND start_ts >= ? GROUP BY label').bind(id, since).all<{ label: string; n: number }>(),
    env.DB.prepare(
      `SELECT start_hour AS hour, SUM(label='early') AS early, SUM(label='ontime') AS ontime, SUM(label='late') AS late, AVG(deviation_sec) AS dev
       FROM trips WHERE route_id = ? AND start_ts >= ? GROUP BY start_hour ORDER BY start_hour`,
    )
      .bind(id, since)
      .all<{ hour: number; early: number; ontime: number; late: number; dev: number }>(),
    env.DB.prepare(
      `SELECT vehicle_no, COUNT(*) AS trips, SUM(label='early') AS early, SUM(label='ontime') AS ontime, SUM(label='late') AS late, AVG(deviation_sec) AS dev
       FROM trips WHERE route_id = ? AND start_ts >= ? GROUP BY vehicle_no ORDER BY dev`,
    )
      .bind(id, since)
      .all<{ vehicle_no: string; trips: number; early: number; ontime: number; late: number; dev: number }>(),
    env.DB.prepare('SELECT SUM(actual_sec) AS a, SUM(n_segs) AS n FROM trips WHERE route_id = ? AND start_ts >= ?').bind(id, since).first<{ a: number | null; n: number | null }>(),
  ]);
  const counts = { early: 0, ontime: 0, late: 0 };
  for (const r of byLabel.results) if (r.label in counts) counts[r.label as keyof typeof counts] = r.n;

  // usually-slow segments: hour mean vs the segment's all-day mean (today's day type)
  const day = dayType(now);
  const names = new Map(ctx.stops.map((s) => [s.ord, s.name]));
  const slow = profileEntries(ctx.profile)
    .filter((e) => e.day === day && e.n >= TUNING.profileMinN)
    .map((e) => {
      const all = profileSegmentDailyMean(ctx.profile, e.ord, day);
      return { ...e, ratio: all ? e.mean / all.mean : 1 };
    })
    .filter((e) => e.ratio >= TUNING.congestionRatio)
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 15)
    .map((e) => ({ fromOrd: e.ord, toOrd: e.ord + 1, fromName: names.get(e.ord) ?? '', toName: names.get(e.ord + 1) ?? '', hour: e.hour, ratio: Math.round(e.ratio * 100) / 100 }));

  // forecast for the next 3 hours of dispatches (vehicle unknown -> excluded from the features)
  const trend = featuresAt(ctx.state, '', now).trend;
  const forecast: { hour: number; probs: Probs }[] = [];
  for (let k = 0; k < 3; k++) {
    const ts = now + k * 3600_000;
    const p = predict(ctx.model, { hour: kstHour(ts), day: dayType(ts), trend: k === 0 ? trend : 'none', vprev: 'none' }, TUNING.modelMinTrips, ['vehicle', 'vprev']);
    if (p) forecast.push({ hour: kstHour(ts), probs: p });
  }

  return {
    routeId: id,
    routeNo: ctx.route.route_no,
    tripsCount: counts.early + counts.ontime + counts.late,
    byLabel: counts,
    byHour: byHour.results.map((h) => ({ hour: h.hour, early: h.early, ontime: h.ontime, late: h.late, avgDeviationSec: Math.round(h.dev) })),
    byVehicle: byVehicle.results.map((v) => ({ vehicleNo: v.vehicle_no, trips: v.trips, early: v.early, ontime: v.ontime, late: v.late, avgDeviationSec: Math.round(v.dev) })),
    slowSegments: slow,
    observedMinPerStop: perStop?.n ? Math.round(((perStop.a ?? 0) / perStop.n / 60) * 100) / 100 : undefined,
    forecast,
    model: quality(ctx.model),
  };
}
