/**
 * "BIS 방식" 기준 — the arrival time regular bus apps show.
 *
 * KakaoMap, the Gwangju bus app and 전국 스마트 버스 do not predict arrivals themselves: they show the ETA the
 * city's BIS center computes (TAGO's arrival API passes the same value through). Korean BIS centers predict
 * stop-to-stop ("구간") travel times from the buses of the same route that just drove each segment, usually the
 * last ~3, with a weighted moving average (newest heaviest), and fall back to the historical time-of-day
 * pattern when there is no recent bus (Kim et al. 2014, KSCE J. 34(2); Chang et al. 2019, KSCE J. 39(6)).
 *
 *   구간 예상(s, t) = Σ wᵢ · 소요ᵢ / Σ wᵢ   over the last ≤3 buses that finished segment s before t
 *                                          (within `staleMin`), w = 0.5 / 0.3 / 0.2
 *                   → otherwise the same day-type/hour historical mean of s
 *                   → otherwise nominalMinPerStop (2 min)
 *   ETA(bus at i → stop j) = max(0, 구간예상(i) − 경과) + Σ_{k=i+1..j−1} 구간예상(k)
 *
 * Gwangju BIS does not publish its exact weights / staleness rule; the values in TUNING.bis are the
 * literature's typical ones.
 */
import { TUNING } from '../config';
import { profileLookup, type Profile } from './profile';
import type { Seg, VehicleState } from './types';

export type BisSource = 'live' | 'history' | 'nominal';

export interface BisContext {
  nominalSec: number;
  profile: Profile | null;
  /** segment observations by ord, newest first */
  byOrd: Map<number, Seg[]>;
}

export function makeBisContext(recent: Seg[], profile: Profile | null, nominalSec: number): BisContext {
  const byOrd = new Map<number, Seg[]>();
  for (const s of recent) {
    const arr = byOrd.get(s[0]) ?? [];
    arr.push(s);
    byOrd.set(s[0], arr);
  }
  for (const arr of byOrd.values()) arr.sort((a, b) => b[2] - a[2]);
  return { nominalSec, profile, byOrd };
}

/** what the BIS would have predicted, at time `at`, for segment `ord` */
export function bisSegSec(ctx: BisContext, ord: number, at: number): { sec: number; source: BisSource } {
  const { weights, staleMin } = TUNING.bis;
  const obs: Seg[] = [];
  for (const s of ctx.byOrd.get(ord) ?? []) {
    if (s[2] > at) continue; // not driven yet at that moment
    if (at - s[2] > staleMin * 60_000) break; // newest first: the rest are older still
    obs.push(s);
    if (obs.length === weights.length) break;
  }
  if (obs.length) {
    let w = 0;
    let v = 0;
    obs.forEach((s, i) => {
      w += weights[i];
      v += weights[i] * s[1];
    });
    return { sec: v / w, source: 'live' };
  }
  const p = ctx.profile ? profileLookup(ctx.profile, ord, at) : null;
  if (p) return { sec: p.mean, source: 'history' };
  return { sec: ctx.nominalSec, source: 'nominal' };
}

/** BIS-style ETA in seconds for a bus currently at stop `v.ord` to reach stop `targetOrd` */
export function bisEtaSec(ctx: BisContext, v: VehicleState, targetOrd: number, now: number): number {
  if (targetOrd <= v.ord) return 0;
  const first = bisSegSec(ctx, v.ord, now).sec;
  const elapsed = v.arrivedAt != null ? (now - v.arrivedAt) / 1000 : first / 2;
  let total = Math.max(0, first - elapsed);
  for (let o = v.ord + 1; o < targetOrd; o++) total += bisSegSec(ctx, o, now).sec;
  return Math.round(total);
}
