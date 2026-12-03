import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '@/api/client';
import type { StopSearchResult } from '@/api/types';
import { Star } from '@/components/ui';
import { useFavorites } from '@/hooks/useFavorites';
import { useColors } from '@/theme';

export default function StopsScreen() {
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<StopSearchResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // debounced search
  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setResults(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .searchStops(query)
        .then((r) => {
          if (cancelled) return;
          setResults(r);
          setError(null);
        })
        .catch((e: Error) => {
          if (!cancelled) setError(e.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const open = (id: string, name: string) =>
    router.push({ pathname: '/stop/[id]', params: { id, name } });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.searchBox, { backgroundColor: c.input, borderColor: c.border }]}>
        <Text style={{ color: c.sub }}>🔍</Text>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="정류장 이름 또는 번호(5자리)"
          placeholderTextColor={c.sub}
          style={[styles.input, { color: c.text }]}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        {loading && <ActivityIndicator size="small" color={c.accent} />}
      </View>
      {error && <Text style={{ color: '#DC2626', paddingHorizontal: 16 }}>{error}</Text>}

      {results === null ? (
        <FlatList
          data={fav.stops}
          keyExtractor={(s) => s.id}
          ListHeaderComponent={<Text style={[styles.section, { color: c.sub }]}>★ 즐겨찾는 정류장</Text>}
          ListEmptyComponent={
            <Text style={{ color: c.sub, padding: 16 }}>
              정류장을 검색하고 도착 정보 화면에서 ☆를 눌러 즐겨찾기에 추가하세요.
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => open(item.id, item.name)}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{item.name}</Text>
                <StopSubline arsId={item.arsId} direction={item.direction} />
              </View>
              <Star on onPress={() => fav.toggleStop(item)} />
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            !loading ? <Text style={{ color: c.sub, padding: 16 }}>검색 결과가 없습니다</Text> : undefined
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => open(item.id, item.name)}
              style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{item.name}</Text>
                <StopSubline arsId={item.arsId} direction={item.direction} />
                <View style={styles.routes}>
                  {item.routes.map((r) => (
                    <View key={`${r.routeId}-${r.ord}`} style={[styles.routeTag, { borderColor: c.accent }]}>
                      <Text style={{ color: c.accent, fontSize: 12, fontWeight: '700' }}>{r.routeNo}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <Star
                on={fav.isStopFav(item.id)}
                onPress={() =>
                  fav.toggleStop({ id: item.id, name: item.name, arsId: item.arsId, direction: item.direction })
                }
              />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

/** "12345 · ○○ 방면": the direction tells apart same-name stops on opposite sides of the road */
function StopSubline({ arsId, direction }: { arsId?: string; direction?: string }) {
  const c = useColors();
  if (!arsId && !direction) return null;
  return (
    <Text style={{ color: c.sub, fontSize: 13, marginTop: 2 }}>
      {direction ? <Text style={{ color: c.text, fontWeight: '600' }}>{direction} 방면</Text> : null}
      {arsId && direction ? ' · ' : ''}
      {arsId}
    </Text>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  input: { flex: 1, paddingVertical: 11, fontSize: 16 },
  section: { paddingHorizontal: 16, paddingVertical: 6, fontSize: 13, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  routes: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  routeTag: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
});
