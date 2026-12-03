import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

const KEY = 'busTracker:favorites:v1';

/** how many routes can be pinned at one stop */
export const MAX_PINS = 3;

export interface FavoriteStop {
  id: string;
  name: string;
  arsId?: string;
  /** next stop name ("○○ 방면") */
  direction?: string;
}

/** a route pinned at a stop: its buses are listed first on that stop's page and in the favorites list */
export interface PinnedRoute {
  routeId: string;
  routeNo: string;
}

interface Stored {
  routes: string[];
  stops: FavoriteStop[];
  /** stopId -> pinned routes (at most MAX_PINS, in the order they were pinned) */
  pins: Record<string, PinnedRoute[]>;
}

interface FavoritesCtx extends Stored {
  loaded: boolean;
  isRouteFav: (routeId: string) => boolean;
  isStopFav: (stopId: string) => boolean;
  toggleRoute: (routeId: string) => void;
  toggleStop: (stop: FavoriteStop) => void;
  pinsOf: (stopId: string) => PinnedRoute[];
  isPinned: (stopId: string, routeId: string) => boolean;
  /** returns false when the stop already has MAX_PINS pinned routes */
  togglePin: (stopId: string, route: PinnedRoute) => boolean;
}

const Ctx = createContext<FavoritesCtx | null>(null);
const NO_PINS: PinnedRoute[] = [];

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Stored>({ routes: [], stops: [], pins: {} });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<Stored>;
        setState({ routes: parsed.routes ?? [], stops: parsed.stops ?? [], pins: parsed.pins ?? {} });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const update = useCallback((fn: (s: Stored) => Stored) => {
    setState((prev) => {
      const next = fn(prev);
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo<FavoritesCtx>(
    () => ({
      ...state,
      loaded,
      isRouteFav: (id) => state.routes.includes(id),
      isStopFav: (id) => state.stops.some((s) => s.id === id),
      toggleRoute: (id) =>
        update((s) => ({
          ...s,
          routes: s.routes.includes(id) ? s.routes.filter((r) => r !== id) : [...s.routes, id],
        })),
      toggleStop: (stop) =>
        update((s) => ({
          ...s,
          stops: s.stops.some((x) => x.id === stop.id)
            ? s.stops.filter((x) => x.id !== stop.id)
            : [...s.stops, stop],
        })),
      pinsOf: (stopId) => state.pins[stopId] ?? NO_PINS,
      isPinned: (stopId, routeId) => (state.pins[stopId] ?? []).some((p) => p.routeId === routeId),
      togglePin: (stopId, route) => {
        const cur = state.pins[stopId] ?? [];
        const pinned = cur.some((p) => p.routeId === route.routeId);
        if (!pinned && cur.length >= MAX_PINS) return false;
        update((s) => {
          const list = s.pins[stopId] ?? [];
          const next = pinned ? list.filter((p) => p.routeId !== route.routeId) : [...list, route];
          const pins = { ...s.pins };
          if (next.length) pins[stopId] = next;
          else delete pins[stopId];
          return { ...s, pins };
        });
        return true;
      },
    }),
    [state, loaded, update],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFavorites(): FavoritesCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useFavorites must be used inside FavoritesProvider');
  return v;
}
