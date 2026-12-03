import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

const KEY = 'busTracker:favorites:v1';

export interface FavoriteStop {
  id: string;
  name: string;
  arsId?: string;
  /** next stop name ("○○ 방면") */
  direction?: string;
}

interface Stored {
  routes: string[];
  stops: FavoriteStop[];
}

interface FavoritesCtx extends Stored {
  loaded: boolean;
  isRouteFav: (routeId: string) => boolean;
  isStopFav: (stopId: string) => boolean;
  toggleRoute: (routeId: string) => void;
  toggleStop: (stop: FavoriteStop) => void;
}

const Ctx = createContext<FavoritesCtx | null>(null);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Stored>({ routes: [], stops: [] });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<Stored>;
        setState({ routes: parsed.routes ?? [], stops: parsed.stops ?? [] });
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
