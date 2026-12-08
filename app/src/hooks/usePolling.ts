import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  /** time of the last successful fetch (ms) */
  fetchedAt: number | undefined;
  /** fetch now; the fetcher gets force = true (새로고침) */
  refresh: () => Promise<void>;
}

/** true while the app (native) / tab (web) is in the foreground */
export function useAppActive(): boolean {
  const [active, setActive] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof document === 'undefined') return;
      const onChange = () => setActive(document.visibilityState !== 'hidden');
      onChange();
      document.addEventListener('visibilitychange', onChange);
      return () => document.removeEventListener('visibilitychange', onChange);
    }
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/**
 * Fetches `fetcher` once, then every `intervalMs` while the screen is focused and the app is
 * in the foreground. Pass intervalMs = 0 for a one-shot fetch. `key` restarts everything.
 */
export function usePolling<T>(
  fetcher: (force: boolean) => Promise<T>,
  key: string,
  intervalMs = 15_000,
): AsyncState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<number>();
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const seq = useRef(0);

  const run = useCallback(async (force = false) => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const d = await fetcherRef.current(force);
      if (my !== seq.current) return;
      setData(d);
      setError(undefined);
      setFetchedAt(Date.now());
    } catch (e) {
      if (my !== seq.current) return;
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, []);

  const lastRun = useRef(0);
  // reset when the key changes (declared before the polling effect so it runs first)
  useEffect(() => {
    lastRun.current = 0;
    setData(undefined);
    setError(undefined);
    setFetchedAt(undefined);
  }, [key]);

  const focused = useIsFocused();
  const active = useAppActive();
  const enabled = focused && active;

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const tick = async () => {
      lastRun.current = Date.now();
      await run();
      if (!cancelled && intervalMs > 0) timer = setTimeout(tick, intervalMs);
    };
    // on resume: fetch now if stale, else wait for the remainder of the interval
    const since = Date.now() - lastRun.current;
    if (intervalMs === 0) {
      if (lastRun.current === 0) tick();
    } else if (since >= intervalMs) tick();
    else timer = setTimeout(tick, intervalMs - since);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, intervalMs, run]);

  const refresh = useCallback(() => {
    lastRun.current = Date.now();
    return run(true);
  }, [run]);

  return { data, error, loading, fetchedAt, refresh };
}
