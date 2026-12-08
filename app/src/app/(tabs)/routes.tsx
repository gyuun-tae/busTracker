import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';

import { USE_MOCK, api, invalidateStaticCache } from '@/api/client';
import type { RouteSummary } from '@/api/types';
import { ErrorView, Loading, SearchBox, Star } from '@/components/ui';
import { useFavorites } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

export default function RoutesScreen() {
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ] = useState('');
  const regions = usePolling(() => api.regions(), 'regions', 0);

  const sections = useMemo(() => {
    const list = regions.data ?? [];
    const byNo = (a: RouteSummary, b: RouteSummary) =>
      a.routeNo.localeCompare(b.routeNo, 'ko', { numeric: true });
    const term = q.trim();
    const match = (r: RouteSummary) =>
      !term || r.routeNo.includes(term) || !!r.startStop?.includes(term) || !!r.endStop?.includes(term);
    const all = list.flatMap((r) => r.routes).filter(match);
    const favs = all.filter((r) => fav.routes.includes(r.id)).sort(byNo);
    const out: { title: string; note?: string; key: string; data: RouteSummary[] }[] = [];
    if (favs.length) out.push({ title: '★ 즐겨찾기', key: 'fav', data: favs });
    for (const r of list) {
      const routes = r.routes.filter(match);
      const tracked = routes.filter((x) => x.tracked).sort(byNo);
      const others = routes.filter((x) => !x.tracked).sort(byNo);
      if (tracked.length)
        out.push({ title: `${r.name} · 실시간 분석 노선 ${tracked.length}개`, note: '서버가 1분마다 확인 · 빠름/정시/늦음 표시', key: `${r.id}:t`, data: tracked });
      if (others.length)
        out.push({ title: `${r.name} · 전체 노선 ${others.length}개`, note: '열어서 보는 동안 1분마다 갱신 · 새로고침으로 바로 갱신', key: `${r.id}:o`, data: others });
    }
    return out;
  }, [regions.data, fav.routes, q]);

  if (!regions.data && regions.error) return <ErrorView error={regions.error} onRetry={regions.refresh} />;
  if (!regions.data) return <Loading />;

  return (
    <SectionList
      style={{ backgroundColor: c.bg }}
      sections={sections}
      keyExtractor={(item, idx) => `${item.id}-${idx}`}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            invalidateStaticCache();
            await regions.refresh();
            setRefreshing(false);
          }}
        />
      }
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <>
          {USE_MOCK && (
            <View style={[styles.mock, { borderColor: c.border }]}>
              <Text style={{ color: c.sub, fontSize: 12 }}>목업 모드 — 서버 없이 예시 데이터를 표시합니다</Text>
            </View>
          )}
          <SearchBox value={q} onChangeText={setQ} placeholder="버스 번호 또는 기점·종점 이름" />
        </>
      }
      renderSectionHeader={({ section }) => (
        <View style={{ backgroundColor: c.bg }}>
          <Text style={[styles.section, { color: c.sub }]}>{section.title}</Text>
          {section.note ? <Text style={{ color: c.sub, fontSize: 11, paddingHorizontal: 16, paddingBottom: 6 }}>{section.note}</Text> : null}
        </View>
      )}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push({ pathname: '/route/[id]', params: { id: item.id } })}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border },
          ]}>
          <Text style={[styles.no, { color: c.accent }]}>{item.routeNo}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontSize: 15 }} numberOfLines={1}>
              {item.startStop ?? '?'} ↔ {item.endStop ?? '?'}
            </Text>
            <Text style={{ color: c.sub, fontSize: 12, marginTop: 2 }}>
              {[
                item.firstTime && item.lastTime ? `${item.firstTime}~${item.lastTime}` : null,
                item.intervalMin ? `배차 ${item.intervalMin}분` : null,
              ]
                .filter(Boolean)
                .join(' · ') || ' '}
            </Text>
          </View>
          <Star on={fav.isRouteFav(item.id)} onPress={() => fav.toggleRoute(item.id)} />
        </Pressable>
      )}
      ListEmptyComponent={<Text style={{ color: c.sub, padding: 24, textAlign: 'center' }}>{q ? '검색 결과가 없습니다' : '노선이 없습니다'}</Text>}
      stickySectionHeadersEnabled
    />
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, fontSize: 13, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  no: { fontSize: 22, fontWeight: '800', minWidth: 56 },
  mock: { margin: 12, marginBottom: 0, padding: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 8 },
});
