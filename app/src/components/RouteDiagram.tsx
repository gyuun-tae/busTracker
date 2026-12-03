import { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import type { CongestedSegment, LiveBus, Stop } from '@/api/types';
import { congestionColor, labelColor, labelTitle, useColors } from '@/theme';

const ROW_H = 58;
const BUS_COL = 104;
const LINE_X = BUS_COL + 14;
const CHIP_H = 24;

interface Props {
  stops: Stop[];
  turnOrd?: number;
  buses: LiveBus[];
  congested: CongestedSegment[];
  selected: string | null;
  /** seconds per stop used to place a bus between two stops */
  segSec: number;
  /** stop the user came from: highlighted and scrolled into view first */
  focusOrd?: number;
  onBusPress: (vehicleNo: string) => void;
  onStopPress: (stop: Stop) => void;
}

/** Vertical 노선도 like Korean bus apps: line + stops, buses placed at their ord. */
export function RouteDiagram({ stops, turnOrd, buses, congested, selected, segSec, focusOrd, onBusPress, onStopPress }: Props) {
  const c = useColors();
  const scroll = useRef<ScrollViewInstance>(null);
  const scrolled = useRef(false);

  // ord -> congestion color for the segment ord -> ord+1
  const segColor = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of congested) for (let o = s.fromOrd; o < s.toOrd; o++) m.set(o, congestionColor(s.ratio));
    return m;
  }, [congested]);

  const placed = useMemo(() => {
    const perOrd = new Map<number, number>();
    return [...buses]
      .sort((a, b) => a.ord - b.ord || a.atStopSinceSec - b.atStopSinceSec)
      .map((b) => {
        const i = perOrd.get(b.ord) ?? 0;
        perOrd.set(b.ord, i + 1);
        const frac = Math.min(b.atStopSinceSec / Math.max(segSec, 1), 0.85);
        const y = (b.ord - 1) * ROW_H + ROW_H / 2 + frac * ROW_H;
        return { bus: b, y, stackIdx: i };
      });
  }, [buses, segSec]);

  // auto-scroll once: to the stop the user came from (a few rows of approaching buses above it), else to the first bus
  useEffect(() => {
    if (scrolled.current) return;
    let y: number;
    if (focusOrd) {
      const idx = stops.findIndex((s) => s.ord === focusOrd);
      if (idx < 0) return;
      y = idx * ROW_H - ROW_H * 5;
    } else {
      if (placed.length === 0) return;
      y = Math.min(...placed.map((p) => p.y)) - 140;
    }
    scrolled.current = true;
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, y), animated: false }), 50);
  }, [placed, focusOrd, stops]);

  const lineStyle = (color: string | undefined) =>
    color ? { backgroundColor: color, width: 8, left: LINE_X - 4 } : { backgroundColor: c.line, width: 4, left: LINE_X - 2 };

  return (
    <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={{ height: stops.length * ROW_H }}>
        {stops.map((s, i) => {
          const isTurn = turnOrd === s.ord;
          const isFocus = focusOrd === s.ord;
          return (
            <Pressable
              key={`${s.ord}-${s.id}`}
              onPress={() => onStopPress(s)}
              style={({ pressed }) => [
                styles.row,
                isFocus && styles.focusRow,
                pressed && { backgroundColor: c.border },
              ]}>
              {i > 0 && <View style={[styles.lineTop, lineStyle(segColor.get(stops[i - 1].ord))]} />}
              <View style={[styles.lineBottom, lineStyle(segColor.get(s.ord))]} />
              <View
                style={[
                  styles.stopDot,
                  { borderColor: isTurn ? '#CA8A04' : c.sub, backgroundColor: isTurn ? '#FACC15' : c.card },
                ]}
              />
              <View style={styles.stopText}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                    {s.name}
                  </Text>
                  {isTurn && (
                    <View style={styles.turnBadge}>
                      <Text style={{ color: '#713F12', fontSize: 11, fontWeight: '700' }}>회차</Text>
                    </View>
                  )}
                  {isFocus && (
                    <View style={styles.focusBadge}>
                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>내 정류장</Text>
                    </View>
                  )}
                </View>
                <Text style={{ color: c.sub, fontSize: 12 }}>
                  {s.ord}번째{s.arsId ? ` · ${s.arsId}` : ''}
                </Text>
              </View>
            </Pressable>
          );
        })}

        {placed.map(({ bus, y, stackIdx }) => {
          const predicted = bus.punctuality.source === 'predicted' && !!bus.punctuality.label;
          const color = labelColor(bus.punctuality);
          const sel = selected === bus.vehicleNo;
          return (
            <View
              key={bus.vehicleNo}
              pointerEvents="box-none"
              style={[StyleSheet.absoluteFill, { zIndex: sel ? 3 : 2 }]}>
              <View
                pointerEvents="none"
                style={[
                  styles.busDot,
                  { top: y - 8, left: LINE_X - 8, backgroundColor: color },
                  // AI prediction = hollow
                  predicted && { backgroundColor: '#fff', borderColor: color, borderWidth: 4 },
                ]}
              />
              <Pressable
                onPress={() => onBusPress(bus.vehicleNo)}
                hitSlop={6}
                style={[
                  styles.busChip,
                  {
                    top: y - CHIP_H / 2 + stackIdx * (CHIP_H + 2),
                    left: 4,
                    backgroundColor: predicted ? '#fff' : color,
                    borderColor: color,
                  },
                  sel && styles.busChipSel,
                ]}>
                <Text style={[styles.busChipText, predicted && { color }]} numberOfLines={1}>
                  🚌 {labelTitle(bus.punctuality)}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center' },
  lineTop: { position: 'absolute', top: 0, height: ROW_H / 2 },
  lineBottom: { position: 'absolute', top: ROW_H / 2, height: ROW_H / 2 },
  stopDot: {
    position: 'absolute',
    left: LINE_X - 7,
    top: ROW_H / 2 - 7,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5,
  },
  stopText: { position: 'absolute', left: LINE_X + 20, right: 12, top: 0, bottom: 0, justifyContent: 'center' },
  turnBadge: { backgroundColor: '#FDE68A', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  focusRow: { backgroundColor: 'rgba(249,115,22,0.18)' },
  focusBadge: { backgroundColor: '#F97316', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  busDot: {
    position: 'absolute',
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#fff',
  },
  busChip: {
    position: 'absolute',
    height: CHIP_H,
    maxWidth: BUS_COL - 8,
    paddingHorizontal: 7,
    borderRadius: CHIP_H / 2,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  busChipSel: { borderColor: '#FACC15', borderWidth: 2.5 },
  busChipText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
