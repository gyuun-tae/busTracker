import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RouteGroup } from '@/arrivals';
import { BASELINE_NAME, etaText } from '@/format';
import { labelColor, useColors } from '@/theme';

import { LabelChip } from './ui';

const PIN = '#F97316';
/** the strip always spans at least this many stops, so one close bus does not sit at the far left */
const MIN_SPAN = 10;

interface Props {
  group: RouteGroup;
  onPress: () => void;
  onTogglePin: () => void;
}

/** 📌 고정 / 고정됨 toggle shown next to the route number */
function PinButton({ on, onPress }: { on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={on ? '고정 해제' : '이 버스 고정'}
      style={[styles.pinBtn, { borderColor: on ? PIN : c.border, backgroundColor: on ? PIN : 'transparent' }]}>
      <Text style={{ color: on ? '#fff' : c.sub, fontSize: 12, fontWeight: '700' }}>{on ? '📌 고정됨' : '📌 고정'}</Text>
    </Pressable>
  );
}

/**
 * One row per route at a stop: the soonest bus (ETA, label, 기준) on top, then the later buses,
 * and a mini route strip with every approaching bus on one line heading to this stop.
 */
export function RouteArrivalRow({ group, onPress, onTogglePin }: Props) {
  const c = useColors();
  const [first, ...rest] = group.arrivals;
  const noColor = group.pinned ? PIN : c.accent;

  if (!first) {
    return (
      <View style={[styles.row, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[styles.no, { color: noColor }]}>{group.routeNo}</Text>
          <PinButton on={group.pinned} onPress={onTogglePin} />
        </View>
        <Text style={{ color: c.sub, marginTop: 4 }}>지금 오는 버스 없음</Text>
      </View>
    );
  }

  const diff = Math.round((first.baselineEtaSec - first.etaSec) / 60);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.border : c.card, borderBottomColor: c.border }]}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[styles.no, { color: noColor }]}>{group.routeNo}</Text>
            {first.analyzed !== false && <LabelChip info={first.punctuality} size="sm" />}
            <PinButton on={group.pinned} onPress={onTogglePin} />
          </View>
          <Text style={{ color: c.sub, fontSize: 13 }}>{first.stopsAway}정류장 전</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.eta, { color: c.text }]}>{etaText(first.etaSec)}</Text>
          {first.analyzed === false ? (
            <Text style={{ color: c.sub, fontSize: 12 }}>{BASELINE_NAME}</Text>
          ) : (
            <Text style={{ color: c.sub, fontSize: 12 }}>
              기준 {etaText(first.baselineEtaSec)} ({BASELINE_NAME})
            </Text>
          )}
          {first.analyzed !== false && Math.abs(diff) >= 1 && (
            <Text style={{ color: c.sub, fontSize: 11 }}>
              기준보다 {Math.abs(diff)}분 {diff > 0 ? '빠름' : '늦음'}
            </Text>
          )}
        </View>
      </View>

      {rest.length > 0 && (
        <Text style={{ color: c.text, fontSize: 13, marginTop: 6 }}>
          다음{' '}
          {rest.map((a, i) => (
            <Text key={a.vehicleNo}>
              {i > 0 ? ' · ' : ''}
              <Text style={{ fontWeight: '700' }}>{etaText(a.etaSec)}</Text>
              <Text style={{ color: c.sub }}> ({a.stopsAway}정류장 전)</Text>
            </Text>
          ))}
        </Text>
      )}

      <Strip group={group} />
    </Pressable>
  );
}

/** ─●────●───●──◎ 이 정류장 : approaching buses on one line, the far end on the left */
function Strip({ group }: { group: RouteGroup }) {
  const c = useColors();
  const span = Math.max(MIN_SPAN, ...group.arrivals.map((a) => a.stopsAway));
  // farthest first so the nearest bus is drawn on top; hide a count that would collide with the previous one
  const sorted = [...group.arrivals].sort((a, b) => b.stopsAway - a.stopsAway);
  const dots: { a: (typeof sorted)[number]; pct: number; showLabel: boolean }[] = [];
  let lastLabelPct = -100;
  for (const a of sorted) {
    const pct = (1 - a.stopsAway / span) * 100;
    const showLabel = pct - lastLabelPct >= 9;
    if (showLabel) lastLabelPct = pct;
    dots.push({ a, pct, showLabel });
  }
  return (
    <View style={styles.strip}>
      <View style={styles.track}>
        <View style={[styles.line, { backgroundColor: c.line }]} />
        {dots.map(({ a, pct, showLabel }) => {
          return (
            <View key={a.vehicleNo} style={[styles.dotWrap, { left: `${pct}%` }]}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: labelColor(a.punctuality) },
                  // AI prediction = hollow
                  a.punctuality.source === 'predicted' && {
                    backgroundColor: '#fff',
                    borderColor: labelColor(a.punctuality),
                    borderWidth: 4,
                  },
                ]}
              />
              {showLabel && <Text style={[styles.dotLabel, { color: c.sub }]}>{a.stopsAway}</Text>}
            </View>
          );
        })}
      </View>
      <View style={styles.here}>
        <View style={styles.hereDot} />
        <Text style={{ color: PIN, fontSize: 11, fontWeight: '700' }}>이 정류장</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  top: { flexDirection: 'row', alignItems: 'center' },
  no: { fontSize: 20, fontWeight: '800' },
  pinBtn: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2 },
  eta: { fontSize: 26, fontWeight: '800' },
  strip: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 10, gap: 6 },
  track: { flex: 1, height: 28 },
  line: { position: 'absolute', left: 0, right: -6, top: 6, height: 3, borderRadius: 2 },
  dotWrap: { position: 'absolute', top: 0, width: 16, marginLeft: -8, alignItems: 'center' },
  dot: { width: 15, height: 15, borderRadius: 8, borderWidth: 2, borderColor: '#fff' },
  dotLabel: { fontSize: 10, marginTop: 1 },
  here: { alignItems: 'center', width: 46 },
  hereDot: { width: 15, height: 15, borderRadius: 8, borderWidth: 3, borderColor: PIN, backgroundColor: '#fff' },
});
