import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, View } from 'react-native';

import { api, regionOfRoute } from '@/api/client';
import type { Arrival } from '@/api/types';
import { groupByRoute } from '@/arrivals';
import { ErrorView, LabelChip, Legend, Loading, Star } from '@/components/ui';
import { etaText, timeText } from '@/format';
import { MAX_PINS, useFavorites } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

const PIN = '#F97316';

type Row = { kind: 'bus'; a: Arrival } | { kind: 'none'; routeId: string; routeNo: string };

export default function StopArrivalsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  const arr = usePolling(() => api.stopArrivals(id), `arrivals:${id}`, 15_000);
  const [nominalMin, setNominalMin] = useState<number | null>(null);
  const [pinFull, setPinFull] = useState(false);

  const firstRoute = arr.data?.routes[0]?.routeId ?? arr.data?.arrivals[0]?.routeId;
  useEffect(() => {
    if (!firstRoute) return;
    regionOfRoute(firstRoute)
      .then((r) => r && setNominalMin(r.nominalMinPerStop))
      .catch(() => {});
  }, [firstRoute]);

  useEffect(() => {
    if (!pinFull) return;
    const t = setTimeout(() => setPinFull(false), 2500);
    return () => clearTimeout(t);
  }, [pinFull]);

  const pins = fav.pinsOf(id);
  const sections = useMemo(() => {
    const groups = groupByRoute(arr.data?.arrivals ?? [], pins);
    const pinnedRows: Row[] = groups
      .filter((g) => g.pinned)
      .flatMap((g) =>
        g.arrivals.length
          ? g.arrivals.map((a): Row => ({ kind: 'bus', a }))
          : [{ kind: 'none', routeId: g.routeId, routeNo: g.routeNo } as Row],
      );
    // other routes: every bus, soonest first
    const otherRows: Row[] = groups
      .filter((g) => !g.pinned)
      .flatMap((g) => g.arrivals)
      .sort((x, y) => x.etaSec - y.etaSec)
      .map((a) => ({ kind: 'bus', a }));
    if (!pinnedRows.length) return [{ key: 'all', title: '', data: otherRows }];
    return [
      { key: 'pinned', title: '📌 고정한 버스', data: pinnedRows },
      { key: 'others', title: '다른 버스', data: otherRows },
    ];
  }, [arr.data, pins]);

  const stop = arr.data?.stop;
  const stopName = stop?.name ?? name ?? '정류장';
  const header = (
    <Stack.Screen
      options={{
        title: stopName,
        headerRight: () => (
          <View style={{ paddingHorizontal: 8 }}>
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

  const nm = nominalMin ?? 2;
  const renderBus = (a: Arrival) => {
    const diff = Math.round((a.nominalEtaSec - a.etaSec) / 60);
    const pinned = fav.isPinned(id, a.routeId);
    return (
      <Pressable
        onPress={() =>
          router.push({
            pathname: '/route/[id]',
            // open the 노선도 at this stop (its position on that route = where the bus is + stops to go)
            params: { id: a.routeId, stopOrd: String(a.busOrd + a.stopsAway) },
          })
        }
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.no, { color: pinned ? PIN : c.accent }]}>{a.routeNo}</Text>
            <LabelChip info={a.punctuality} size="sm" />
          </View>
          <Text style={{ color: c.sub, fontSize: 13 }}>
            {a.stopsAway}정류장 전 · {a.vehicleNo}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.eta, { color: c.text }]}>{etaText(a.etaSec)}</Text>
          <Text style={{ color: c.sub, fontSize: 12 }}>
            기준 {Math.round(a.nominalEtaSec / 60)}분 ({a.stopsAway}정류장 × {nm}분)
          </Text>
          {Math.abs(diff) >= 1 && (
            <Text style={{ color: c.sub, fontSize: 11 }}>
              기준보다 {Math.abs(diff)}분 {diff > 0 ? '빠름' : '늦음'}
            </Text>
          )}
        </View>
      </Pressable>
    );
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
          {timeText(arr.data.updatedAt)} 기준 · 15초마다 갱신{arr.error ? ' · ⚠️ 갱신 실패' : ''}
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

        <Legend compact />
        <Text style={{ color: c.sub, fontSize: 12, paddingBottom: 6 }}>
          큰 숫자: 실제 구간 소요시간과 이 버스의 속도를 반영한 예상 도착시간{'\n'}
          기준: 일반 버스 앱 방식, 남은 정류장 수 × {nm}분
        </Text>
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(r) => (r.kind === 'bus' ? `${r.a.routeId}-${r.a.vehicleNo}` : `none-${r.routeId}`)}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <Text style={[styles.section, { color: section.key === 'pinned' ? PIN : c.sub }]}>{section.title}</Text>
          ) : null
        }
        renderItem={({ item }) =>
          item.kind === 'bus' ? (
            renderBus(item.a)
          ) : (
            <View style={[styles.row, { backgroundColor: c.card, borderBottomColor: c.border }]}>
              <Text style={[styles.no, { color: PIN }]}>{item.routeNo}</Text>
              <Text style={{ color: c.sub, marginLeft: 12 }}>지금 오는 버스 없음</Text>
            </View>
          )
        }
        ListEmptyComponent={<Text style={{ color: c.sub, padding: 24, textAlign: 'center' }}>도착 예정 버스가 없습니다</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  pinBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  pinChip: { borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, fontSize: 13, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  no: { fontSize: 20, fontWeight: '800' },
  eta: { fontSize: 26, fontWeight: '800' },
});
