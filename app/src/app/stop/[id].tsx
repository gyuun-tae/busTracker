import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { api, regionOfRoute } from '@/api/client';
import { ErrorView, LabelChip, Legend, Loading, Star } from '@/components/ui';
import { etaText, timeText } from '@/format';
import { useFavorites } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

export default function StopArrivalsScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  const arr = usePolling(() => api.stopArrivals(id), `arrivals:${id}`, 15_000);
  const [nominalMin, setNominalMin] = useState<number | null>(null);

  const firstRoute = arr.data?.arrivals[0]?.routeId;
  useEffect(() => {
    if (!firstRoute) return;
    regionOfRoute(firstRoute)
      .then((r) => r && setNominalMin(r.nominalMinPerStop))
      .catch(() => {});
  }, [firstRoute]);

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
        <Legend compact />
        <Text style={{ color: c.sub, fontSize: 12, paddingBottom: 6 }}>
          큰 숫자: 실제 구간 소요시간과 이 버스의 속도를 반영한 예상 도착시간{'\n'}
          기준: 일반 버스 앱 방식, 남은 정류장 수 × {nominalMin ?? 2}분
        </Text>
      </View>
      <FlatList
        data={arr.data.arrivals}
        keyExtractor={(a) => `${a.routeId}-${a.vehicleNo}`}
        ListEmptyComponent={<Text style={{ color: c.sub, padding: 24, textAlign: 'center' }}>도착 예정 버스가 없습니다</Text>}
        renderItem={({ item: a }) => {
          const diff = Math.round((a.nominalEtaSec - a.etaSec) / 60);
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
                  <Text style={[styles.no, { color: c.accent }]}>{a.routeNo}</Text>
                  <LabelChip info={a.punctuality} size="sm" />
                </View>
                <Text style={{ color: c.sub, fontSize: 13 }}>
                  {a.stopsAway}정류장 전 · {a.vehicleNo}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.eta, { color: c.text }]}>{etaText(a.etaSec)}</Text>
                <Text style={{ color: c.sub, fontSize: 12 }}>
                  기준 {Math.round(a.nominalEtaSec / 60)}분 ({a.stopsAway}정류장 × {nominalMin ?? 2}분)
                </Text>
                {Math.abs(diff) >= 1 && (
                  <Text style={{ color: c.sub, fontSize: 11 }}>
                    기준보다 {Math.abs(diff)}분 {diff > 0 ? '빠름' : '늦음'}
                  </Text>
                )}
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth },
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
