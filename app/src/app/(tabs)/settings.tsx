import Constants from 'expo-constants';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { API_URL, USE_MOCK, api } from '@/api/client';
import { BASELINE_HOW, BASELINE_NAME, timeText } from '@/format';
import { Card, LabelChip } from '@/components/ui';
import { usePolling } from '@/hooks/usePolling';
import { useColors } from '@/theme';

function Row({ k, v }: { k: string; v: string }) {
  const c = useColors();
  return (
    <View style={styles.kv}>
      <Text style={{ color: c.sub }}>{k}</Text>
      <Text style={{ color: c.text, flexShrink: 1, textAlign: 'right' }} selectable>
        {v}
      </Text>
    </View>
  );
}

const pctText = (v: number | null | undefined) => (v == null ? '-' : `${Math.round(v * 100)}%`);

export default function SettingsScreen() {
  const c = useColors();
  const health = usePolling(() => api.health(), 'health', 60_000);
  const h = health.data;

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 12, gap: 12 }}>
      <Card>
        <Text style={[styles.h, { color: c.text }]}>서버</Text>
        <Row k="API" v={USE_MOCK ? '목업 모드 (내장 예시 데이터)' : API_URL || '같은 서버 (PWA)'} />
        {health.error && <Text style={{ color: '#DC2626', marginTop: 6 }}>상태 확인 실패: {health.error.message}</Text>}
        {h && (
          <>
            <Row k="상태" v={h.ok ? '정상 ✅' : '문제 있음 ⚠️'} />
            <Row k="데이터 제공" v={h.provider} />
            <Row k="마지막 수집" v={timeText(h.lastCollectAt)} />
            <Row k="오늘 API 호출" v={`${h.callsToday.toLocaleString()} / ${h.dailyBudget.toLocaleString()}`} />
            <Row k="실시간 분석 노선" v={`${h.trackedRoutes}개 (1분마다)`} />
            {h.allRoutes != null && <Row k="전체 노선" v={`${h.allRoutes}개 (보는 동안만 갱신)`} />}
            <Row k="기록된 운행" v={`${h.tripsRecorded.toLocaleString()}회`} />
            {h.baselineMode && (
              <Row
                k="정시 기준"
                v={h.baselineMode === 'bis' ? '버스 앱 방식 (BIS)' : h.baselineMode === 'hybrid' ? '평소 소요시간' : '정류장당 2분'}
              />
            )}
            {h.model && (
              <>
                <Row k="AI 모델 정확도" v={`${pctText(h.model.accuracy)} (단순 기준 ${pctText(h.model.baselineAccuracy)})`} />
                <Row k="학습 / 평가 운행" v={`${h.model.trainedTrips.toLocaleString()} / ${h.model.evaluatedTrips.toLocaleString()}회`} />
              </>
            )}
            {!!h.errors?.length && (
              <View style={{ marginTop: 8 }}>
                <Text style={{ color: c.sub, marginBottom: 4 }}>최근 오류</Text>
                {h.errors.map((e, i) => (
                  <Text key={i} style={{ color: '#DC2626', fontSize: 13 }} selectable>
                    • {e}
                  </Text>
                ))}
              </View>
            )}
          </>
        )}
      </Card>

      <Card>
        <Text style={[styles.h, { color: c.text }]}>라벨 설명</Text>
        <View style={styles.labelRow}>
          <LabelChip info={{ label: 'early', source: 'observed' }} />
          <Text style={[styles.desc, { color: c.text }]}>최근 8개 구간을 정시 기준(버스 앱이 예상한 시간)보다 15% 이상(최소 1분) 빨리 달린 버스</Text>
        </View>
        <View style={styles.labelRow}>
          <LabelChip info={{ label: 'ontime', source: 'observed' }} />
          <Text style={[styles.desc, { color: c.text }]}>정시 기준과의 차이가 ±15%(최소 1분) 이내</Text>
        </View>
        <View style={styles.labelRow}>
          <LabelChip info={{ label: 'late', source: 'observed' }} />
          <Text style={[styles.desc, { color: c.text }]}>정시 기준보다 15% 이상(최소 1분) 늦게 달린 버스 (정체·승객 많음 등)</Text>
        </View>
        <View style={styles.labelRow}>
          <LabelChip info={{ label: 'late', source: 'predicted' }} />
          <Text style={[styles.desc, { color: c.text }]}>
            속이 빈 표시(흰 바탕 + 색 테두리) = AI 예측. 이번 운행에서 지난 구간이 3개 미만이라 과거 기록으로 학습한 모델이 예측한 값
          </Text>
        </View>
        <View style={styles.labelRow}>
          <LabelChip info={{ label: null, source: 'none' }} />
          <Text style={[styles.desc, { color: c.text }]}>아직 판단할 데이터 없음</Text>
        </View>
        <Text style={{ color: c.text, marginTop: 10, fontSize: 14, fontWeight: '700' }}>정시 기준 = {BASELINE_NAME}</Text>
        <Text style={{ color: c.sub, marginTop: 4, fontSize: 13 }}>{BASELINE_HOW}.</Text>
        <Text style={{ color: c.sub, marginTop: 6, fontSize: 13 }}>
          큰 숫자로 보이는 busTracker 예상시간은 여기에 그 버스 자체의 빠르기(최근 구간 속도)와 과거 같은 시간대 기록을 더해
          보정한 값입니다.
        </Text>
      </Card>

      <Card>
        <Text style={[styles.h, { color: c.text }]}>앱 정보</Text>
        <Row k="버전" v={Constants.expoConfig?.version ?? '-'} />
        <Row k="지도" v="Leaflet · © OpenStreetMap contributors" />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: 16, fontWeight: '800', marginBottom: 8 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 4 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  desc: { flex: 1, fontSize: 13 },
});
