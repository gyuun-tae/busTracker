/**
 * Historical segment-time profile: for each (day type, hour, segment) the running mean/variance of
 * measured travel times. n is capped so old data fades out (subway construction phases, detours change).
 */
import { TUNING } from '../config';
import { dayType, kstHour, type DayType } from './time';
import type { Seg } from './types';

export interface Profile {
  v: 1;
  /** key `${day}|${hour}|${ord}` -> [n, mean, m2] */
  e: Record<string, [number, number, number]>;
}

export const emptyProfile = (): Profile => ({ v: 1, e: {} });

const key = (day: DayType, hour: number, ord: number) => `${day}|${hour}|${ord}`;

export function profileAdd(p: Profile, segs: Seg[]): void {
  for (const [ord, dur, endTs] of segs) {
    const k = key(dayType(endTs), kstHour(endTs), ord);
    const cur = p.e[k] ?? [0, 0, 0];
    let [n, mean, m2] = cur;
    if (n >= TUNING.profileMaxN) {
      // forget: rescale so the new sample has weight 1/maxN
      m2 = (m2 * (TUNING.profileMaxN - 1)) / n;
      n = TUNING.profileMaxN - 1;
    }
    n += 1;
    const d = dur - mean;
    mean += d / n;
    m2 += d * (dur - mean);
    p.e[k] = [n, Math.round(mean * 10) / 10, Math.round(m2)];
  }
}

/** usual travel time of segment `ord` around time ts; tries the exact hour, then the neighbouring hours */
export function profileLookup(p: Profile, ord: number, ts: number, minN = TUNING.profileMinN): { mean: number; n: number } | null {
  const day = dayType(ts);
  const h = kstHour(ts);
  const exact = p.e[key(day, h, ord)];
  if (exact && exact[0] >= minN) return { mean: exact[1], n: exact[0] };
  let n = 0;
  let sum = 0;
  for (const hh of [h - 1, h, h + 1]) {
    const e = p.e[key(day, (hh + 24) % 24, ord)];
    if (e) {
      n += e[0];
      sum += e[0] * e[1];
    }
  }
  if (n >= minN) return { mean: sum / n, n };
  return null;
}

/** all-day mean of a segment (used to say "this hour is usually X times slower") */
export function profileSegmentDailyMean(p: Profile, ord: number, day: DayType): { mean: number; n: number } | null {
  let n = 0;
  let sum = 0;
  for (let h = 0; h < 24; h++) {
    const e = p.e[key(day, h, ord)];
    if (e) {
      n += e[0];
      sum += e[0] * e[1];
    }
  }
  return n ? { mean: sum / n, n } : null;
}

export function profileEntries(p: Profile) {
  return Object.entries(p.e).map(([k, [n, mean]]) => {
    const [day, hour, ord] = k.split('|');
    return { day: day as DayType, hour: Number(hour), ord: Number(ord), n, mean };
  });
}
