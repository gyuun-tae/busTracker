/**
 * Punctuality label (빠름 / 정시 / 늦음).
 *
 * Baseline ("정시"), per segment:
 *   - bis    : what regular bus apps (KakaoMap, 광주 BIS, 전국 스마트 버스) predicted for that segment when the bus
 *              started it — the last few buses' times on it, else its usual time, else 2 min. See core/bis.ts.
 *   - nominal: every stop takes `nominalMinPerStop` minutes ("N정류장 전 ≈ N×2분").
 *   - hybrid : the historical profile of that segment at that hour when we have enough samples, nominal otherwise.
 *
 * deviation = Σ actual − Σ baseline over the bus's last `labelWindowSegs` segments.
 * on time if |deviation| <= max(tolMinSec, tolRatio × Σ baseline); otherwise early (negative) / late (positive).
 */
import type { PunctualityLabel } from '../api-types';
import { TUNING, type BaselineMode } from '../config';
import { bisSegSec, makeBisContext } from './bis';
import { profileLookup, type Profile } from './profile';
import type { Seg } from './types';

/** baseline seconds of segment `ord` that the bus finished at `endTs` after `dur` seconds */
export type BaselineFn = (ord: number, endTs: number, dur: number) => number;

export function makeBaseline(mode: BaselineMode, nominalSec: number, profile: Profile | null, recent: Seg[] = []): BaselineFn {
  if (mode === 'bis') {
    const ctx = makeBisContext(recent, profile, nominalSec);
    // judged against what the apps showed when the bus entered the segment
    return (ord, endTs, dur) => bisSegSec(ctx, ord, endTs - dur * 1000).sec;
  }
  if (mode === 'nominal' || !profile) return () => nominalSec;
  return (ord, ts) => profileLookup(profile, ord, ts, 5)?.mean ?? nominalSec;
}

export interface Measured {
  label: PunctualityLabel;
  deviationSec: number;
  paceRatio: number;
  actualSec: number;
  baselineSec: number;
  sampleSegments: number;
}

export function classify(actualSec: number, baselineSec: number): PunctualityLabel {
  const dev = actualSec - baselineSec;
  const tol = Math.max(TUNING.tolMinSec, TUNING.tolRatio * baselineSec);
  if (dev <= -tol) return 'early';
  if (dev >= tol) return 'late';
  return 'ontime';
}

export function measure(segs: Seg[], baseline: BaselineFn, window: number | null = TUNING.labelWindowSegs): Measured | null {
  const use = window == null ? segs : segs.slice(-window);
  if (use.length === 0) return null;
  let actual = 0;
  let base = 0;
  for (const [ord, dur, endTs] of use) {
    actual += dur;
    base += baseline(ord, endTs, dur);
  }
  return {
    label: classify(actual, base),
    deviationSec: Math.round(actual - base),
    paceRatio: Math.round((actual / base) * 1000) / 1000,
    actualSec: Math.round(actual),
    baselineSec: Math.round(base),
    sampleSegments: use.length,
  };
}
