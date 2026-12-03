import { useColorScheme } from '@/hooks/useColorScheme';

import type { LabelInfo, PunctualityLabel } from './api/types';

/** Punctuality colors — shared by chips, 노선도 and map markers. */
export const LabelColors = {
  early: '#2563EB',
  ontime: '#16A34A',
  late: '#DC2626',
  none: '#9CA3AF',
} as const;

export const CongestionColors = {
  moderate: '#F97316', // ratio 1.3 – 1.6
  heavy: '#B91C1C', // ratio >= 1.6
} as const;

export const LabelText: Record<PunctualityLabel | 'none', string> = {
  early: '빠름',
  ontime: '정시',
  late: '늦음',
  none: '정보없음',
};

export function labelKey(info: LabelInfo | undefined): PunctualityLabel | 'none' {
  return info?.label ?? 'none';
}

export function labelColor(info: LabelInfo | undefined): string {
  return LabelColors[labelKey(info)];
}

/** e.g. "빠름", "늦음 · 예측" */
export function labelTitle(info: LabelInfo | undefined): string {
  const base = LabelText[labelKey(info)];
  return info?.source === 'predicted' && info.label ? `${base} · 예측` : base;
}

export function congestionColor(ratio: number): string {
  return ratio >= 1.6 ? CongestionColors.heavy : CongestionColors.moderate;
}

export const Palette = {
  light: {
    bg: '#F3F4F6',
    card: '#FFFFFF',
    text: '#111827',
    sub: '#6B7280',
    border: '#E5E7EB',
    accent: '#2563EB',
    star: '#F59E0B',
    line: '#CBD5E1',
    input: '#FFFFFF',
  },
  dark: {
    bg: '#0B0F17',
    card: '#161B26',
    text: '#F3F4F6',
    sub: '#9CA3AF',
    border: '#273042',
    accent: '#60A5FA',
    star: '#FBBF24',
    line: '#475569',
    input: '#1F2633',
  },
};

export type Colors = (typeof Palette)['light'];

export function useColors(): Colors & { dark: boolean } {
  const dark = useColorScheme() === 'dark';
  return { ...(dark ? Palette.dark : Palette.light), dark };
}
