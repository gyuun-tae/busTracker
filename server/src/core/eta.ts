/**
 * ETA correction.
 *
 * expected(seg) = (K · prior + Σ wᵢ · liveᵢ) / (K + Σ wᵢ)
 *   prior  = historical profile of that segment at this hour (fallback: nominal minutes/stop)
 *   liveᵢ  = the same segment just driven by other buses (last 30 min), wᵢ = 0.5^(age / half-life)
 * → a jam that appeared 10 minutes ago (subway construction, accident) pulls the estimate immediately,
 *   and it relaxes back to the usual value as observations age.
 *
 * pace(bus) = this bus's own actual/expected ratio over its last segments, shrunk toward 1 (or toward the
 * model's prediction when there is no live data yet) and clipped.
 *
 * ETA(bus → stop S) = remaining part of the current segment + Σ expected(seg) · pace for the segments in between.
 */
import type { CongestedSegment } from '../api-types';
import { TUNING } from '../config';
import type { Probs } from './model';
import { profileLookup, type Profile } from './profile';
import type { Seg, VehicleState } from './types';

export interface EtaContext {
  now: number;
  nominalSec: number;
  profile: Profile | null;
  /** live observations grouped by segment ord */
  recentByOrd: Map<number, Seg[]>;
}

export function makeEtaContext(now: number, nominalSec: number, profile: Profile | null, recent: Seg[]): EtaContext {
  const recentByOrd = new Map<number, Seg[]>();
  const maxAge = TUNING.etaRecentMaxAgeMin * 60_000;
  for (const s of recent) {
    if (now - s[2] > maxAge || s[2] > now) continue;
    const arr = recentByOrd.get(s[0]) ?? [];
    arr.push(s);
    recentByOrd.set(s[0], arr);
  }
  return { now, nominalSec, profile, recentByOrd };
}

export function usualSec(ctx: EtaContext, ord: number, ts = ctx.now): { sec: number; fromHistory: boolean } {
  const p = ctx.profile ? profileLookup(ctx.profile, ord, ts) : null;
  return p ? { sec: p.mean, fromHistory: true } : { sec: ctx.nominalSec, fromHistory: false };
}

export function expectedSec(ctx: EtaContext, ord: number, useLive = true): number {
  const prior = usualSec(ctx, ord).sec;
  const live = useLive ? ctx.recentByOrd.get(ord) : undefined;
  if (!live?.length) return prior;
  let wSum = 0;
  let vSum = 0;
  for (const [, dur, endTs] of live) {
    const ageMin = (ctx.now - endTs) / 60_000;
    const w = Math.pow(0.5, ageMin / TUNING.etaRecentHalfLifeMin);
    wSum += w;
    vSum += w * dur;
  }
  const K = TUNING.etaPriorWeight;
  return (K * prior + vSum) / (K + wSum);
}

const PRED_PACE: Probs = { early: 0.88, ontime: 1, late: 1.12 };

export function paceFactor(ctx: EtaContext, v: VehicleState, probs: Probs | null): number {
  const segs = v.segs.slice(-TUNING.paceWindowSegs);
  const prior = probs ? probs.early * PRED_PACE.early + probs.ontime * PRED_PACE.ontime + probs.late * PRED_PACE.late : 1;
  if (!segs.length) return prior;
  let actual = 0;
  let expect = 0;
  for (const [ord, dur] of segs) {
    actual += dur;
    expect += usualSec(ctx, ord).sec;
  }
  const raw = actual / expect;
  const n = segs.length;
  const shrunk = prior + (raw - prior) * (n / (n + TUNING.paceShrink));
  const [lo, hi] = TUNING.paceClip;
  return Math.min(hi, Math.max(lo, shrunk));
}

export interface EtaOptions {
  useLive?: boolean;
  usePace?: boolean;
}

/** seconds until the bus (currently at ord v.ord) reaches stop `targetOrd` */
export function etaSec(ctx: EtaContext, v: VehicleState, targetOrd: number, probs: Probs | null, opt: EtaOptions = {}): number {
  const useLive = opt.useLive ?? true;
  const pace = opt.usePace === false ? 1 : paceFactor(ctx, v, probs);
  if (targetOrd <= v.ord) return 0;
  const first = expectedSec(ctx, v.ord, useLive) * pace;
  const elapsed = v.arrivedAt != null ? (ctx.now - v.arrivedAt) / 1000 : first / 2;
  let total = Math.max(first - elapsed, Math.min(30, first * 0.2));
  for (let o = v.ord + 1; o < targetOrd; o++) total += expectedSec(ctx, o, useLive) * pace;
  return Math.round(total);
}

export function congestedSegments(ctx: EtaContext): CongestedSegment[] {
  const out: CongestedSegment[] = [];
  for (const [ord, live] of ctx.recentByOrd) {
    const usual = usualSec(ctx, ord);
    if (!usual.fromHistory) continue; // without history we cannot tell what "usual" is
    const cur = expectedSec(ctx, ord);
    const ratio = cur / usual.sec;
    if (ratio >= TUNING.congestionRatio && live.length) out.push({ fromOrd: ord, toOrd: ord + 1, ratio: Math.round(ratio * 100) / 100 });
  }
  return out.sort((a, b) => a.fromOrd - b.fromOrd);
}
