import type { Arrival } from './api/types';
import type { PinnedRoute } from './hooks/useFavorites';

export interface RouteGroup {
  routeId: string;
  routeNo: string;
  pinned: boolean;
  /** upcoming buses of this route, soonest first (may be empty for a pinned route) */
  arrivals: Arrival[];
}

/**
 * Arrivals grouped by route: pinned routes first (in pin order, kept even with no bus coming),
 * then the other routes ordered by their soonest bus.
 */
export function groupByRoute(arrivals: Arrival[], pins: PinnedRoute[]): RouteGroup[] {
  const byRoute = new Map<string, Arrival[]>();
  for (const a of [...arrivals].sort((x, y) => x.etaSec - y.etaSec)) {
    byRoute.set(a.routeId, [...(byRoute.get(a.routeId) ?? []), a]);
  }
  const pinnedIds = new Set(pins.map((p) => p.routeId));
  const pinned = pins.map((p) => ({ routeId: p.routeId, routeNo: p.routeNo, pinned: true, arrivals: byRoute.get(p.routeId) ?? [] }));
  const others = [...byRoute.entries()]
    .filter(([id]) => !pinnedIds.has(id))
    .map(([routeId, list]) => ({ routeId, routeNo: list[0].routeNo, pinned: false, arrivals: list }));
  return [...pinned, ...others];
}
