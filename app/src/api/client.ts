import { createMockClient } from './mock';
import type {
  Health,
  RegionInfo,
  RouteDetail,
  RouteLive,
  RouteStats,
  StopArrivals,
  StopSearchResult,
} from './types';

export interface ApiClient {
  health(): Promise<Health>;
  regions(): Promise<RegionInfo[]>;
  route(routeId: string): Promise<RouteDetail>;
  /** refresh = 새로고침: ask the server to poll the source now */
  routeLive(routeId: string, refresh?: boolean): Promise<RouteLive>;
  routeStats(routeId: string): Promise<RouteStats>;
  searchStops(q: string): Promise<StopSearchResult[]>;
  stopArrivals(stopId: string, refresh?: boolean): Promise<StopArrivals>;
}

const RAW_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
/** "same-origin": the PWA is served by the API Worker itself, so requests use relative URLs */
export const SAME_ORIGIN = RAW_API_URL === 'same-origin';
export const API_URL = SAME_ORIGIN ? '' : RAW_API_URL;
export const USE_MOCK = process.env.EXPO_PUBLIC_USE_MOCK === '1' || RAW_API_URL === '';

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

function createHttpClient(base: string): ApiClient {
  async function get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(base + path, { headers: { Accept: 'application/json' } });
    } catch (e) {
      throw new ApiError(`서버에 연결할 수 없습니다 (${(e as Error).message})`);
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 200);
      } catch {}
      throw new ApiError(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`, res.status);
    }
    return (await res.json()) as T;
  }
  const enc = encodeURIComponent;
  return {
    health: () => get('/api/health'),
    regions: () => get('/api/regions'),
    route: (id) => get(`/api/routes/${enc(id)}`),
    routeLive: (id, refresh) => get(`/api/routes/${enc(id)}/live${refresh ? '?refresh=1' : ''}`),
    routeStats: (id) => get(`/api/routes/${enc(id)}/stats`),
    searchStops: (q) => get(`/api/stops/search?q=${enc(q)}`),
    stopArrivals: (id, refresh) => get(`/api/stops/${enc(id)}/arrivals${refresh ? '?refresh=1' : ''}`),
  };
}

const base: ApiClient = USE_MOCK ? createMockClient() : createHttpClient(API_URL);

// Regions + route details change rarely: cache them for the session.
let regionsPromise: Promise<RegionInfo[]> | null = null;
const routeCache = new Map<string, Promise<RouteDetail>>();

export const api: ApiClient = {
  ...base,
  regions() {
    if (!regionsPromise) {
      regionsPromise = base.regions().catch((e) => {
        regionsPromise = null;
        throw e;
      });
    }
    return regionsPromise;
  },
  route(id) {
    let p = routeCache.get(id);
    if (!p) {
      p = base.route(id).catch((e) => {
        routeCache.delete(id);
        throw e;
      });
      routeCache.set(id, p);
    }
    return p;
  },
};

/** Clears cached regions / route details (pull-to-refresh on the routes list). */
export function invalidateStaticCache() {
  regionsPromise = null;
  routeCache.clear();
}

/** Looks up a route's region in the (cached) region list. */
export async function regionOfRoute(routeId: string): Promise<RegionInfo | undefined> {
  const regions = await api.regions();
  return regions.find((r) => r.routes.some((rt) => rt.id === routeId));
}
