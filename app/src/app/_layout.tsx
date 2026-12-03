import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from '@/hooks/useColorScheme';

import { FavoritesProvider } from '@/hooks/useFavorites';
import { Palette } from '@/theme';

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  const p = dark ? Palette.dark : Palette.light;
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, primary: p.accent, background: p.bg, card: p.card, text: p.text, border: p.border },
  };
  return (
    <ThemeProvider value={theme}>
      <FavoritesProvider>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerBackTitle: '뒤로' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'busTracker' }} />
          <Stack.Screen name="route/[id]/index" options={{ title: '노선' }} />
          <Stack.Screen name="route/[id]/stats" options={{ title: '노선 통계' }} />
          <Stack.Screen name="stop/[id]" options={{ title: '도착 정보' }} />
        </Stack>
      </FavoritesProvider>
    </ThemeProvider>
  );
}
