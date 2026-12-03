import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LiveBus, PunctualityLabel } from '@/api/types';
import { baselineText, deviationText, durationText, paceText, sourceText } from '@/format';
import { LabelColors, LabelText, useColors } from '@/theme';

import { Card, LabelChip } from './ui';

const ORDER: PunctualityLabel[] = ['early', 'ontime', 'late'];

/** Bottom card describing one bus (map tap or 노선도 chip tap). */
export function BusCard({ bus, onClose }: { bus: LiveBus; onClose: () => void }) {
  const c = useColors();
  const p = bus.punctuality;
  const dev = deviationText(p.deviationSec);
  const pace = paceText(p.paceRatio);
  const basis = baselineText(p);
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.vehicle, { color: c.text }]}>{bus.vehicleNo}</Text>
        {bus.lowFloor && (
          <View style={[styles.badge, { borderColor: c.accent }]}>
            <Text style={{ color: c.accent, fontSize: 11, fontWeight: '700' }}>저상</Text>
          </View>
        )}
        <View style={{ flex: 1 }} />
        <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="닫기">
          <Text style={{ color: c.sub, fontSize: 20 }}>✕</Text>
        </Pressable>
      </View>
      <Text style={{ color: c.sub, marginTop: 2 }}>
        {bus.ord}. {bus.stopName} · {durationText(bus.atStopSinceSec)} 전 통과
      </Text>
      <View style={[styles.row, { marginTop: 10, gap: 8 }]}>
        <LabelChip info={p} />
        <Text style={{ color: c.sub, fontSize: 12, flexShrink: 1 }}>{sourceText(p)}</Text>
      </View>
      {dev && <Text style={[styles.big, { color: c.text }]}>{dev}</Text>}
      {basis && <Text style={{ color: c.sub, fontSize: 12, marginTop: 2 }}>{basis}</Text>}
      {pace && <Text style={{ color: c.sub, fontSize: 12 }}>{pace}</Text>}
      {p.probs && (
        <View style={{ marginTop: 10 }}>
          <Text style={{ color: c.sub, fontSize: 12, marginBottom: 4 }}>AI 모델 확률</Text>
          {ORDER.map((k) => {
            const v = p.probs?.[k] ?? 0;
            return (
              <View key={k} style={styles.probRow}>
                <Text style={{ color: c.text, width: 36, fontSize: 12 }}>{LabelText[k]}</Text>
                <View style={[styles.probTrack, { backgroundColor: c.border }]}>
                  <View style={{ width: `${Math.round(v * 100)}%`, backgroundColor: LabelColors[k], height: '100%', borderRadius: 4 }} />
                </View>
                <Text style={{ color: c.sub, width: 40, textAlign: 'right', fontSize: 12 }}>
                  {Math.round(v * 100)}%
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { margin: 10, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, elevation: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  vehicle: { fontSize: 18, fontWeight: '800' },
  badge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  big: { fontSize: 17, fontWeight: '700', marginTop: 8 },
  probRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 2 },
  probTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
});
