import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api, regionOfRoute } from '@/api/client';
import { BusCard } from '@/components/BusCard';
import BusMap from '@/components/map/BusMap';
import { RouteDiagram } from '@/components/RouteDiagram';
import { ErrorView, HeaderButton, Legend, Loading, RefreshButton, Segmented, Star } from '@/components/ui';
import { timeText } from '@/format';
import { useFavorites } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { LabelColors, useColors } from '@/theme';

type Mode = 'map' | 'diagram';

export default function RouteDetailScreen() {
  const { id, stopOrd } = useLocalSearchParams<{ id: string; stopOrd?: string }>();
  // opened from a stop's arrivals: start on the 노선도 at that stop (the map also starts zoomed on it)
  const focusOrd = stopOrd ? Number(stopOrd) || undefined : undefined;
  const c = useColors();
  const router = useRouter();
  const fav = useFavorites();
  const [mode, setMode] = useState<Mode>(focusOrd ? 'diagram' : 'map');
  const [selected, setSelected] = useState<string | null>(null);
  const [nominalMin, setNominalMin] = useState(2);

  const detail = usePolling(() => api.route(id), `route:${id}`, 0);
  // every minute while this screen is open (the server polls the bus source for it); 새로고침 = now
  const live = usePolling((force) => api.routeLive(id, force), `live:${id}`, 60_000);

  useEffect(() => {
    regionOfRoute(id)
      .then((r) => r && setNominalMin(r.nominalMinPerStop))
      .catch(() => {});
  }, [id]);

  const buses = live.data?.buses ?? [];
  const congested = live.data?.congestedSegments ?? [];
  const selectedBus = useMemo(() => buses.find((b) => b.vehicleNo === selected), [buses, selected]);
  const counts = useMemo(() => {
    const m = { early: 0, ontime: 0, late: 0, none: 0 };
    for (const b of buses) m[b.punctuality.label ?? 'none']++;
    return m;
  }, [buses]);

  const title = detail.data ? `${detail.data.routeNo}번` : '노선';
  const header = (
    <Stack.Screen
      options={{
        title,
        headerRight: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <RefreshButton loading={live.loading} onPress={live.refresh} />
            <Star on={fav.isRouteFav(id)} onPress={() => fav.toggleRoute(id)} />
            <HeaderButton label="통계" onPress={() => router.push({ pathname: '/route/[id]/stats', params: { id } })} />
          </View>
        ),
      }}
    />
  );

  if (!detail.data) {
    return (
      <>
        {header}
        {detail.error ? <ErrorView error={detail.error} onRetry={detail.refresh} /> : <Loading />}
      </>
    );
  }
  const route = detail.data;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {header}
      <View style={[styles.top, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={1}>
          {route.startStop ?? route.stops[0]?.name} ↔ {route.endStop ?? route.stops[route.stops.length - 1]?.name}
        </Text>
        <Text style={{ color: c.sub, fontSize: 12, marginTop: 2 }}>
          운행 {buses.length}대 ·{' '}
          <Text style={{ color: LabelColors.early }}>빠름 {counts.early}</Text> ·{' '}
          <Text style={{ color: LabelColors.ontime }}>정시 {counts.ontime}</Text> ·{' '}
          <Text style={{ color: LabelColors.late }}>늦음 {counts.late}</Text>
          {counts.none ? ` · 정보없음 ${counts.none}` : ''} · {timeText(live.data?.updatedAt)} 기준
          {live.error || live.data?.error ? ' · ⚠️ 갱신 실패' : ''}
        </Text>
        {live.data && !live.data.tracked && (
          <Text style={{ color: c.sub, fontSize: 11, marginTop: 2 }}>
            이 화면을 보는 동안 1분마다 갱신 · 빠름/정시/늦음은 버스가 3정류장 이상 지나야 표시
          </Text>
        )}
        <View style={{ marginTop: 8 }}>
          <Segmented<Mode>
            options={[
              { key: 'map', label: '지도' },
              { key: 'diagram', label: '노선도' },
            ]}
            value={mode}
            onChange={setMode}
          />
        </View>
        <Legend compact />
        {congested.length > 0 && (
          <Text style={{ color: c.sub, fontSize: 11, paddingHorizontal: 12 }}>
            주황/빨강 굵은 선 = 정체 구간 (평소보다 1.3배 이상 오래 걸림)
          </Text>
        )}
      </View>

      <View style={{ flex: 1 }}>
        {mode === 'map' ? (
          <BusMap
            routeKey={route.id}
            stops={route.stops}
            turnOrd={route.turnOrd}
            focusOrd={focusOrd}
            buses={buses}
            congested={congested}
            selected={selected}
            dark={c.dark}
            onBusPress={setSelected}
            onMapPress={() => setSelected(null)}
          />
        ) : (
          <RouteDiagram
            stops={route.stops}
            turnOrd={route.turnOrd}
            buses={buses}
            congested={congested}
            selected={selected}
            segSec={nominalMin * 60}
            focusOrd={focusOrd}
            onBusPress={setSelected}
            onStopPress={(s) => router.push({ pathname: '/stop/[id]', params: { id: s.id, name: s.name } })}
          />
        )}
        {selectedBus && (
          <View style={styles.cardWrap} pointerEvents="box-none">
            <BusCard bus={selectedBus} onClose={() => setSelected(null)} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 12, paddingTop: 10, borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 4 },
  cardWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
