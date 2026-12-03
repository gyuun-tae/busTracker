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

/** "평균보다 2분 빠름" / "평균보다 1분 30초 늦음" / "평균과 같음" */
export function deviationText(deviationSec: number | undefined): string | null {
  if (deviationSec == null) return null;
  if (Math.abs(deviationSec) < 15) return '평균과 거의 같음';
  return `평균보다 ${durationText(deviationSec)} ${deviationSec < 0 ? '빠름' : '늦음'}`;
}

/** "속도비 0.85 (평균보다 15% 빠름)" */
export function paceText(paceRatio: number | undefined): string | null {
  if (paceRatio == null) return null;
  const pct = Math.round(Math.abs(1 - paceRatio) * 100);
  if (pct === 0) return `속도비 ${paceRatio.toFixed(2)} (평균 속도)`;
  return `속도비 ${paceRatio.toFixed(2)} (평균보다 ${pct}% ${paceRatio < 1 ? '빠름' : '느림'})`;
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
