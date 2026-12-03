import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { api, regionOfRoute } from '@/api/client';
import type { LabelCounts, PunctualityLabel } from '@/api/types';
import { Card, ErrorView, Loading } from '@/components/ui';
import { deviationText, pct } from '@/format';
import { usePolling } from '@/hooks/usePolling';
import { LabelColors, LabelText, useColors } from '@/theme';

const ORDER: PunctualityLabel[] = ['early', 'ontime', 'late'];
const total = (c: LabelCounts) => c.early + c.ontime + c.late;

function ShareBar({ counts, height = 14 }: { counts: Record<PunctualityLabel, number>; height?: number }) {
  const c = useColors();
  const sum = ORDER.reduce((s, k) => s + counts[k], 0);
  return (
    <View style={[styles.bar, { height, backgroundColor: c.border }]}>
      {sum > 0 &&
        ORDER.map((k) => (counts[k] > 0 ? <View key={k} style={{ flex: counts[k], backgroundColor: LabelColors[k] }} /> : null))}
    </View>
  );
}

const pctText = (v: number | null | undefined) => (v == null ? '-' : `${Math.round(v * 100)}%`);

export default function RouteStatsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const stats = usePolling(() => api.routeStats(id), `stats:${id}`, 0);
  const [nominalMin, setNominalMin] = useState<number | null>(null);
  useEffect(() => {
    regionOfRoute(id)
      .then((r) => r && setNominalMin(r.nominalMinPerStop))
      .catch(() => {});
  }, [id]);

  const s = stats.data;
  const header = <Stack.Screen options={{ title: s ? `${s.routeNo}번 통계` : '노선 통계' }} />;
  if (!s) {
    return (
      <>
        {header}
        {stats.error ? <ErrorView error={stats.error} onRetry={stats.refresh} /> : <Loading />}
      </>
    );
  }

  const all = total(s.byLabel);
  const maxHour = Math.max(1, ...s.byHour.map(total));
  const H = 110;

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 12, gap: 12 }}>
      {header}
      <Card>
        <Text style={[styles.h, { color: c.text }]}>전체 운행 {s.tripsCount.toLocaleString()}회</Text>
        <ShareBar counts={s.byLabel} height={20} />
        <View style={styles.legendRow}>
          {ORDER.map((k) => (
            <Text key={k} style={{ color: LabelColors[k], fontWeight: '700' }}>
              {LabelText[k]} {pct(s.byLabel[k], all)}%
            </Text>
          ))}
        </View>
        {s.observedMinPerStop != null && (
          <Text style={{ color: c.text, marginTop: 8 }}>
            실측 평균 정류장당 <Text style={{ fontWeight: '800' }}>{s.observedMinPerStop.toFixed(1)}분</Text>
            <Text style={{ color: c.sub }}> (기준 {nominalMin ?? '-'}분)</Text>
          </Text>
        )}
      </Card>

      {!!s.forecast?.length && (
        <Card>
          <Text style={[styles.h, { color: c.text }]}>AI 예측: 다음 몇 시간 배차 버스</Text>
          {s.forecast.map((f) => (
            <View key={f.hour} style={styles.fcRow}>
              <Text style={{ color: c.text, width: 40 }}>{f.hour}시</Text>
              <View style={{ flex: 1 }}>
                <ShareBar counts={f.probs} />
              </View>
              <Text style={{ color: c.sub, fontSize: 11, width: 112, textAlign: 'right' }}>
                {ORDER.map((k) => `${LabelText[k][0]}${Math.round(f.probs[k] * 100)}`).join(' ')}
              </Text>
            </View>
          ))}
          {s.model && (
            <Text style={{ color: c.sub, fontSize: 12, marginTop: 6 }}>
              모델 정확도 {pctText(s.model.accuracy)} · 단순 기준 {pctText(s.model.baselineAccuracy)} (학습{' '}
              {s.model.trainedTrips}회 · 평가 {s.model.evaluatedTrips}회)
            </Text>
          )}
        </Card>
      )}

      <Card>
        <Text style={[styles.h, { color: c.text }]}>시간대별</Text>
        <View style={[styles.hours, { height: H + 18 }]}>
          {s.byHour.map((h) => {
            const t = total(h);
            return (
              <View key={h.hour} style={styles.hourCol}>
                <View style={{ height: H, justifyContent: 'flex-end', width: '100%', alignItems: 'center' }}>
                  <View style={{ height: (t / maxHour) * H, width: '70%', borderRadius: 3, overflow: 'hidden' }}>
                    {[...ORDER].reverse().map((k) =>
                      h[k] > 0 ? <View key={k} style={{ flex: h[k], backgroundColor: LabelColors[k] }} /> : null,
                    )}
                  </View>
                </View>
                <Text style={{ color: c.sub, fontSize: 9, marginTop: 2 }}>{h.hour}</Text>
              </View>
            );
          })}
        </View>
        <Text style={{ color: c.sub, fontSize: 11 }}>막대 높이 = 운행 횟수, 색 = 라벨 비율 (아래부터 빠름·정시·늦음)</Text>
      </Card>

      <Card>
        <Text style={[styles.h, { color: c.text }]}>차량별 (평균 편차 순)</Text>
        <View style={[styles.tr, { borderBottomColor: c.border }]}>
          <Text style={[styles.th, { color: c.sub, flex: 1.6 }]}>차량</Text>
          <Text style={[styles.th, { color: c.sub, flex: 0.6 }]}>운행</Text>
          <Text style={[styles.th, { color: c.sub, flex: 1.4 }]}>라벨 비율</Text>
          <Text style={[styles.th, { color: c.sub, flex: 1.2, textAlign: 'right' }]}>평균</Text>
        </View>
        {s.byVehicle.map((v) => (
          <View key={v.vehicleNo} style={[styles.tr, { borderBottomColor: c.border }]}>
            <Text style={{ color: c.text, flex: 1.6, fontSize: 13 }} numberOfLines={1}>
              {v.vehicleNo}
            </Text>
            <Text style={{ color: c.text, flex: 0.6, fontSize: 13 }}>{v.trips}</Text>
            <View style={{ flex: 1.4, paddingRight: 8 }}>
              <ShareBar counts={v} height={10} />
            </View>
            <Text
              style={{
                flex: 1.2,
                fontSize: 12,
                textAlign: 'right',
                color: v.avgDeviationSec < -30 ? LabelColors.early : v.avgDeviationSec > 30 ? LabelColors.late : c.text,
              }}>
              {deviationText(v.avgDeviationSec)?.replace('기준보다 ', '')}
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <Text style={[styles.h, { color: c.text }]}>자주 느린 구간</Text>
        {s.slowSegments.length === 0 && <Text style={{ color: c.sub }}>아직 데이터가 부족합니다</Text>}
        {s.slowSegments.map((g, i) => (
          <View key={i} style={[styles.tr, { borderBottomColor: c.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text }}>
                {g.fromName} → {g.toName}
              </Text>
              <Text style={{ color: c.sub, fontSize: 12 }}>
                {g.fromOrd}~{g.toOrd}번째 정류장 · {g.hour}시대
              </Text>
            </View>
            <Text style={{ color: g.ratio >= 1.6 ? '#B91C1C' : '#F97316', fontWeight: '800' }}>
              평소 {g.ratio.toFixed(1)}배
            </Text>
          </View>
        ))}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: 16, fontWeight: '800', marginBottom: 10 },
  bar: { flexDirection: 'row', borderRadius: 6, overflow: 'hidden' },
  legendRow: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 8 },
  fcRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 4 },
  hours: { flexDirection: 'row', alignItems: 'flex-end' },
  hourCol: { flex: 1, alignItems: 'center' },
  tr: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  th: { fontSize: 12, fontWeight: '700' },
});
