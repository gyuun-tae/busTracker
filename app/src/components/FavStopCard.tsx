import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/client';
import { groupByRoute } from '@/arrivals';
import { etaText } from '@/format';
import { useFavorites, type FavoriteStop } from '@/hooks/useFavorites';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

import { LabelChip, Star } from './ui';

const PIN = '#F97316';
/** routes shown per stop when nothing is pinned */
const SHOW_ROUTES = 3;

/** A favorite stop with its upcoming buses (pinned routes first), refreshed every minute. */
export function FavStopCard({ stop, onOpen }: { stop: FavoriteStop; onOpen: () => void }) {
  const c = useColors();
  const fav = useFavorites();
  const pins = fav.pinsOf(stop.id);
  const arr = usePolling(() => api.stopArrivals(stop.id), `fav-arrivals:${stop.id}`, 60_000);
  const direction = stop.direction ?? arr.data?.stop.direction;

  const groups = groupByRoute(arr.data?.arrivals ?? [], pins);
  const shown = pins.length ? groups.filter((g) => g.pinned) : groups.slice(0, SHOW_ROUTES);

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border }]}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{stop.name}</Text>
          <Text style={{ color: c.sub, fontSize: 12, marginTop: 1 }}>
            {direction ? <Text style={{ color: c.text, fontWeight: '600' }}>{direction} 방면</Text> : null}
            {direction && stop.arsId ? ' · ' : ''}
            {stop.arsId}
          </Text>
        </View>
        <Star on onPress={() => fav.toggleStop(stop)} />
      </View>

      {!arr.data ? (
        <Text style={{ color: c.sub, fontSize: 13, marginTop: 6 }}>{arr.error ? '도착 정보를 불러오지 못함' : '불러오는 중…'}</Text>
      ) : shown.length === 0 ? (
        <Text style={{ color: c.sub, fontSize: 13, marginTop: 6 }}>지금 오는 버스 없음</Text>
      ) : (
        <View style={{ marginTop: 6, gap: 4 }}>
          {shown.map((g) => {
            const first = g.arrivals[0];
            return (
              <View key={g.routeId} style={styles.line}>
                <Text style={[styles.no, { color: g.pinned ? PIN : c.accent }]}>
                  {g.pinned ? '📌' : ''}
                  {g.routeNo}
                </Text>
                {first ? (
                  <>
                    <LabelChip info={first.punctuality} size="sm" />
                    <Text style={[styles.eta, { color: c.text }]}>{etaText(first.etaSec)}</Text>
                    <Text style={{ color: c.sub, fontSize: 12 }}>{first.stopsAway}정류장 전</Text>
                    {g.arrivals[1] && (
                      <Text style={{ color: c.sub, fontSize: 12, marginLeft: 'auto' }}>
                        다음 {etaText(g.arrivals[1].etaSec)}
                      </Text>
                    )}
                  </>
                ) : (
                  <Text style={{ color: c.sub, fontSize: 13 }}>지금 오는 버스 없음</Text>
                )}
              </View>
            );
          })}
          {!pins.length && groups.length > SHOW_ROUTES && (
            <Text style={{ color: c.sub, fontSize: 12 }}>외 {groups.length - SHOW_ROUTES}개 노선 · 눌러서 전체 보기</Text>
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  no: { fontSize: 16, fontWeight: '800', minWidth: 52 },
  eta: { fontSize: 16, fontWeight: '800' },
});
