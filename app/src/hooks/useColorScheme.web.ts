import { useEffect, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

/**
 * Web pages are pre-rendered (static export) without knowing the viewer's theme, i.e. in light mode.
 * Return 'light' for the first client render so hydration matches, then switch to the real scheme.
 */
export function useColorScheme() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const scheme = useRNColorScheme();
  return hydrated ? scheme : 'light';
}
