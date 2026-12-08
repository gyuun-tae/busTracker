import type { Stop } from './api-types';
import { emptyModel, type NBModel } from './core/model';
import { emptyProfile, type Profile } from './core/profile';
import { emptyRouteState, type RouteState } from './core/types';
import type { Env } from './env';

export interface RouteRow {
  id: string;
  region_id: string;
  provider: string;
  provider_route_id: string;
  route_no: string;
  start_stop: string | null;
  end_stop: string | null;
  first_time: string | null;
  last_time: string | null;
  interval_min: number | null;
  turn_ord: number | null;
  active: number;
  /** 1 = polled by the cron every minute (labels, history); 0 = only polled while someone has it open */
  tracked: number;
}

export async function getRoutes(env: Env, opts: { activeOnly?: boolean; trackedOnly?: boolean } = {}): Promise<RouteRow[]> {
  const where = [opts.activeOnly !== false && 'active = 1', opts.trackedOnly && 'tracked = 1'].filter(Boolean);
  const q = `SELECT * FROM routes ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY region_id, route_no`;
  return (await env.DB.prepare(q).all<RouteRow>()).results;
}

/** API calls made today (KST) for one operation, e.g. 'getRouteAcctoBusLcList' */
export async function callsToday(env: Env, op: string, day: string): Promise<number> {
  return (await env.DB.prepare('SELECT calls FROM usage WHERE day = ? AND op = ?').bind(day, op).first<{ calls: number }>())?.calls ?? 0;
}

export const recordCalls = (env: Env, day: string, op: string, n: number) =>
  env.DB.prepare('INSERT INTO usage (day, op, calls) VALUES (?, ?, ?) ON CONFLICT(day, op) DO UPDATE SET calls = calls + excluded.calls').bind(day, op, n);

export async function getRoute(env: Env, id: string): Promise<RouteRow | null> {
  return env.DB.prepare('SELECT * FROM routes WHERE id = ?').bind(id).first<RouteRow>();
}

// stops rarely change: cache per isolate for 10 minutes
const stopCache = new Map<string, { at: number; stops: Stop[] }>();

export async function getStops(env: Env, routeId: string): Promise<Stop[]> {
  const hit = stopCache.get(routeId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.stops;
  const rows = (
    await env.DB.prepare('SELECT ord, stop_id, name, ars_id, lat, lng FROM route_stops WHERE route_id = ? ORDER BY ord')
      .bind(routeId)
      .all<{ ord: number; stop_id: string; name: string; ars_id: string | null; lat: number; lng: number }>()
  ).results;
  const stops: Stop[] = rows.map((r) => ({ id: r.stop_id, ord: r.ord, name: r.name, arsId: r.ars_id ?? undefined, lat: r.lat, lng: r.lng }));
  stopCache.set(routeId, { at: Date.now(), stops });
  return stops;
}

export function invalidateStops(routeId: string) {
  stopCache.delete(routeId);
}

export function segDistances(stops: Stop[]): number[] {
  const d = [0];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const dy = (a.lat - b.lat) * 111_000;
    const dx = (a.lng - b.lng) * 111_000 * Math.cos((a.lat * Math.PI) / 180);
    d[a.ord] = Math.sqrt(dx * dx + dy * dy);
  }
  return d;
}

/** D1 allows at most 100 bound parameters per query, so long IN-lists are split */
async function selectIn<T>(env: Env, sql: string, values: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += 90) {
    const part = values.slice(i, i + 90);
    const r = await env.DB.prepare(`${sql} (${part.map(() => '?').join(',')})`).bind(...part).all<T>();
    out.push(...r.results);
  }
  return out;
}

export async function getBlobs(env: Env, keys: string[]): Promise<Map<string, any>> {
  const out = new Map<string, any>();
  if (!keys.length) return out;
  const rows = await selectIn<{ key: string; json: string }>(env, 'SELECT key, json FROM blobs WHERE key IN', keys);
  for (const r of rows) out.set(r.key, JSON.parse(r.json));
  return out;
}

export const putBlob = (env: Env, key: string, value: unknown, now: number) =>
  env.DB.prepare('INSERT INTO blobs (key, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').bind(
    key,
    JSON.stringify(value),
    now,
  );

export async function getStates(env: Env, routeIds: string[]): Promise<Map<string, RouteState>> {
  const out = new Map<string, RouteState>();
  if (!routeIds.length) return out;
  const rows = await selectIn<{ route_id: string; json: string }>(env, 'SELECT route_id, json FROM route_state WHERE route_id IN', routeIds);
  for (const r of rows) out.set(r.route_id, JSON.parse(r.json));
  for (const id of routeIds) if (!out.has(id)) out.set(id, emptyRouteState());
  return out;
}

export const putState = (env: Env, routeId: string, s: RouteState, now: number) =>
  env.DB.prepare('INSERT INTO route_state (route_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(route_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').bind(
    routeId,
    JSON.stringify(s),
    now,
  );

export interface RouteContext {
  route: RouteRow;
  stops: Stop[];
  state: RouteState;
  profile: Profile;
  model: NBModel;
}

export async function loadRouteContext(env: Env, routeId: string): Promise<RouteContext | null> {
  const route = await getRoute(env, routeId);
  if (!route) return null;
  const [stops, states, blobs] = await Promise.all([
    getStops(env, routeId),
    getStates(env, [routeId]),
    getBlobs(env, [`profile:${routeId}`, `model:${routeId}`]),
  ]);
  return {
    route,
    stops,
    state: states.get(routeId)!,
    profile: blobs.get(`profile:${routeId}`) ?? emptyProfile(),
    model: blobs.get(`model:${routeId}`) ?? emptyModel(),
  };
}
