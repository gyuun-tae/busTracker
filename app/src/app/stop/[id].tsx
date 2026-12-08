import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import { groupByRoute, type RouteGroup } from '@/arrivals';
import { RouteArrivalRow } from '@/components/RouteArrivalRow';
import { ErrorView, Legend, Loading, RefreshButton, Star } from '@/components/ui';
import { timeText } from '@/format';
import { MAX_PINS, useFavorites } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

const PIN = '#F97316';

export default function StopArrivalsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  // every minute while open; 새로고침 asks the server to fetch now
  const arr = usePolling((force) => api.stopArrivals(id, force), `arrivals:${id}`, 60_000);
  const [pinFull, setPinFull] = useState(false);

  useEffect(() => {
    if (!pinFull) return;
    const t = setTimeout(() => setPinFull(false), 2500);
    return () => clearTimeout(t);
  }, [pinFull]);

  const pins = fav.pinsOf(id);
  // one row per route (its buses merged), pinned routes first
  const sections = useMemo(() => {
    const groups = groupByRoute(arr.data?.arrivals ?? [], pins);
    const pinned = groups.filter((g) => g.pinned);
    const others = groups.filter((g) => !g.pinned);
    if (!pinned.length) return [{ key: 'all', title: '', data: others }];
    return [
      { key: 'pinned', title: '📌 고정한 버스', data: pinned },
      { key: 'others', title: '다른 버스', data: others },
    ];
  }, [arr.data, pins]);

  // routes that stop here but have no arrival time right now (not analyzed and no bus-app answer)
  const noInfo = useMemo(() => {
    const have = new Set((arr.data?.arrivals ?? []).map((a) => a.routeId));
    return (arr.data?.routes ?? []).filter((r) => !have.has(r.routeId));
  }, [arr.data]);

  const stop = arr.data?.stop;
  const stopName = stop?.name ?? name ?? '정류장';
  const header = (
    <Stack.Screen
      options={{
        title: stopName,
        headerRight: () => (
          <View style={{ paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <RefreshButton loading={arr.loading} onPress={arr.refresh} />
            <Star
              on={fav.isStopFav(id)}
              onPress={() => fav.toggleStop({ id, name: stopName, arsId: stop?.arsId, direction: stop?.direction })}
            />
          </View>
        ),
      }}
    />
  );

  if (!arr.data) {
    return (
      <>
        {header}
        {arr.error ? <ErrorView error={arr.error} onRetry={arr.refresh} /> : <Loading />}
      </>
    );
  }

  const openRoute = (g: RouteGroup) => {
    const a = g.arrivals[0];
    router.push({
      pathname: '/route/[id]',
      // open the 노선도 at this stop (its position on that route = where the bus is + stops to go)
      params: a ? { id: g.routeId, stopOrd: String(a.busOrd + a.stopsAway) } : { id: g.routeId },
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <View style={[styles.top, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <Text style={{ color: c.text, fontSize: 18, fontWeight: '800' }}>{stopName}</Text>
        {stop?.direction ? (
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{stop.direction} 방면</Text>
        ) : null}
        <Text style={{ color: c.sub, fontSize: 12 }}>
          {stop?.arsId ? `${stop.arsId} · ` : ''}
          {timeText(arr.data.updatedAt)} 기준 · 1분마다 갱신{arr.error ? ' · ⚠️ 갱신 실패' : ''}
        </Text>

        {arr.data.routes.length > 0 && (
          <View style={{ marginTop: 8 }}>
            <Text style={{ color: c.sub, fontSize: 12 }}>
              📌 버스 고정 · 누르면 그 버스가 맨 위에 나옴 (최대 {MAX_PINS}개)
            </Text>
            <View style={styles.pinBar}>
              {arr.data.routes.map((r) => {
                const on = fav.isPinned(id, r.routeId);
                return (
                  <Pressable
                    key={r.routeId}
                    onPress={() => {
                      if (!fav.togglePin(id, r)) setPinFull(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${r.routeNo}번 ${on ? '고정 해제' : '고정'}`}
                    style={[
                      styles.pinChip,
                      { borderColor: on ? PIN : c.border, backgroundColor: on ? PIN : 'transparent' },
                    ]}>
                    <Text style={{ color: on ? '#fff' : c.text, fontWeight: '700', fontSize: 13 }}>
                      {on ? '📌 ' : ''}
                      {r.routeNo}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {pinFull && (
              <Text style={{ color: PIN, fontSize: 12, marginTop: 4 }}>
                최대 {MAX_PINS}개까지 고정할 수 있어요. 다른 버스를 먼저 해제하세요.
              </Text>
            )}
          </View>
        )}

        {arr.data.error && noInfo.length ? (
          <Text style={{ color: PIN, fontSize: 12, marginTop: 6 }}>
            버스 앱 도착시간(공공데이터 도착정보 API)이 아직 연결되지 않아 일부 노선은 도착시간이 없어요. 아래 목록에서 노선을 누르면 실시간 위치를 볼 수 있어요.
          </Text>
        ) : null}
        <Legend compact />
        <Text style={{ color: c.sub, fontSize: 12, paddingBottom: 6 }}>
          큰 숫자: 실제 구간 소요시간과 이 버스의 속도를 반영한 예상 도착시간{'\n'}
          기준: 카카오맵·광주버스 앱과 같은 방식(직전 버스 3대의 구간 소요시간)으로 계산한 도착시간{'\n'}
          빠름/정시/늦음이 없는 버스: 실시간 분석 노선이 아니라 버스 앱 도착시간만 표시 (노선을 열어 보면 분석 시작)
        </Text>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(g) => g.routeId}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text style={[styles.section, { color: section.key === 'pinned' ? PIN : c.sub }]}>{section.title}</Text>
          ) : null
        }
        renderItem={({ item }) => (
          <RouteArrivalRow
            group={item}
            onPress={() => openRoute(item)}
            onTogglePin={() => {
              if (!fav.togglePin(id, { routeId: item.routeId, routeNo: item.routeNo })) setPinFull(true);
            }}
          />
        )}
        ListEmptyComponent={
          noInfo.length ? undefined : <Text style={{ color: c.sub, padding: 24, textAlign: 'center' }}>도착 예정 버스가 없습니다</Text>
        }
        ListFooterComponent={
          noInfo.length ? (
            <View style={{ paddingBottom: 24 }}>
              <Text style={[styles.section, { color: c.sub }]}>도착시간 없는 노선 · 누르면 실시간 위치</Text>
              {noInfo.map((r) => (
                <Pressable
                  key={r.routeId}
                  onPress={() => router.push({ pathname: '/route/[id]', params: { id: r.routeId } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.routeNo}번 실시간 위치 보기`}
                  style={[styles.noInfoRow, { backgroundColor: c.card, borderBottomColor: c.border }]}>
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: '800', minWidth: 90 }}>{r.routeNo}</Text>
                  <Text style={{ color: c.sub, fontSize: 13, flex: 1 }}>실시간 위치 보기 ›</Text>
                </Pressable>
              ))}
            </View>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  pinBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pinChip: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  noInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontSize: 13, fontWeight: '800' },
});
