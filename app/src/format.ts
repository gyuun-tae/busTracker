import type { LabelInfo } from './api/types';

/** 75 -> "1분 15초", 600 -> "10분" */
export function durationText(sec: number): string {
  const s = Math.abs(Math.round(sec));
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 10 || r < 10) return `${Math.round(s / 60)}분`;
  return `${m}분 ${r}초`;
}

/** ETA, big number style: "곧 도착" / "4분" */
export function etaText(sec: number): string {
  if (sec < 60) return '곧 도착';
  return `${Math.round(sec / 60)}분`;
}

/** "기준보다 2분 빠름" / "기준보다 1분 30초 늦음" / "기준과 거의 같음" */
export function deviationText(deviationSec: number | undefined): string | null {
  if (deviationSec == null) return null;
  if (Math.abs(deviationSec) < 15) return '기준과 거의 같음';
  return `기준보다 ${durationText(deviationSec)} ${deviationSec < 0 ? '빠름' : '늦음'}`;
}

/** one-line name of the 기준, shown under arrival times */
export const BASELINE_NAME = '버스 앱 도착시간';

/** how the 기준 is computed, for the 설정 page and explanations */
export const BASELINE_HOW =
  '카카오맵·광주버스 앱·전국 스마트 버스가 보여주는 도착시간과 같은 방식(광주 BIS 방식). ' +
  '구간마다 방금 지나간 같은 노선 버스 3대의 소요시간을 최근 버스에 가중치(50·30·20%)를 두어 평균하고, ' +
  '20분 안에 지나간 버스가 없으면 같은 요일·시간대의 평소 소요시간, 그것도 없으면 정류장당 2분으로 계산';

/**
 * What the 기준 is, so the user can check the label:
 * "최근 8개 구간 실제 13분 · 기준 16분 (버스 앱이 예상한 시간)"
 */
export function baselineText(info: LabelInfo): string | null {
  const n = info.sampleSegments;
  if (info.actualSec == null || info.baselineSec == null || !n) return null;
  const how =
    info.baselineMode === 'hybrid'
      ? '이 구간들의 같은 시간대 평소 소요시간'
      : info.baselineMode === 'nominal'
        ? `${n}정류장 × ${info.nominalMinPerStop ?? 2}분`
        : '버스 앱이 그 구간에 예상한 시간';
  return `최근 ${n}개 구간 실제 ${durationText(info.actualSec)} · 기준 ${durationText(info.baselineSec)} (${how})`;
}

/** "기준 대비 속도 15% 빠름" */
export function paceText(paceRatio: number | undefined): string | null {
  if (paceRatio == null) return null;
  const pct = Math.round(Math.abs(1 - paceRatio) * 100);
  if (pct === 0) return '기준과 같은 속도';
  return `기준 대비 속도 ${pct}% ${paceRatio < 1 ? '빠름' : '느림'}`;
}

export function sourceText(info: LabelInfo): string {
  switch (info.source) {
    case 'observed':
      return info.sampleSegments
        ? `실측 · 최근 ${info.sampleSegments}개 구간 기준`
        : '실측 · 이번 운행 구간 기록 기준';
    case 'predicted':
      return '예측(AI) · 실측 구간이 부족해 과거 운행 기록으로 예측';
    default:
      return '아직 판단할 데이터가 없음';
  }
}

export function timeText(iso: string | undefined | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function pct(n: number, total: number): number {
  return total > 0 ? Math.round((n / total) * 100) : 0;
}
