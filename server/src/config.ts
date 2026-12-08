/**
 * Regions and tuning knobs. To add a region: append a RegionConfig. Every route of a region is registered
 * automatically (a few per cron run); trackedRouteNos are the ones polled every minute for 빠름/정시/늦음 —
 * add a number there (or POST /api/admin/routes) to track it, within the daily API quota.
 */
export type ProviderName = 'tago' | 'gjbis' | 'mock';

export interface RegionConfig {
  id: string;
  name: string;
  center: { lat: number; lng: number };
  provider: ProviderName;
  /** TAGO city code (getCtyCodeList). Gwangju = 24 */
  tagoCityCode?: string;
  /** 정시 기준: 정류장 1개당 분. "N정류장 전 = N x 2분" */
  nominalMinPerStop: number;
  trackedRouteNos: string[];
  /** KST hours [from, to) when no buses run -> collector idles to save API quota */
  quietHours: [number, number];
}

export const REGIONS: RegionConfig[] = [
  {
    id: 'gwangju',
    name: '광주',
    center: { lat: 35.1595, lng: 126.8526 },
    provider: 'tago',
    tagoCityCode: '24',
    nominalMinPerStop: 2,
    trackedRouteNos: ['30', '57', '24', '08', '07', '788'],
    quietHours: [1, 5],
  },
];

export const TUNING = {
  // --- punctuality label ---
  /** label uses the last N completed segments of the current trip */
  labelWindowSegs: 8,
  /** fewer than this -> fall back to the model's prediction */
  labelMinSegs: 3,
  /** |deviation| within max(tolMinSec, tolRatio * baseline) counts as on time */
  tolMinSec: 60,
  tolRatio: 0.15,

  // --- tracking ---
  /** ord jump larger than this between polls is treated as a data gap (not measured) */
  maxJump: 8,
  minSegSec: 10,
  maxSegSec: 1800,
  /** vehicle missing from the feed this long -> trip finished */
  vanishMs: 10 * 60_000,
  /** trips shorter than this are not recorded */
  minTripSegs: 5,
  /** real-time segment observations kept this long (the BIS 기준 of a whole trip looks back this far) */
  recentWindowMs: 90 * 60_000,

  // --- "BIS 방식" 기준 (what KakaoMap / 광주 BIS / 전국 스마트 버스 show), see core/bis.ts ---
  bis: {
    /** weighted moving average over the last buses on the segment, newest first */
    weights: [0.5, 0.3, 0.2],
    /** a segment observation older than this is not "real time" any more -> historical mean */
    staleMin: 20,
  },

  // --- ETA ---
  /** weight (in pseudo-observations) of the historical/nominal prior vs live observations */
  etaPriorWeight: 1.5,
  /** live observation half-life, minutes */
  etaRecentHalfLifeMin: 12,
  /** live obs older than this are ignored for ETA */
  etaRecentMaxAgeMin: 30,
  /** pace factor shrinkage: n/(n+k) */
  paceShrink: 4,
  paceClip: [0.7, 1.4] as [number, number],
  paceWindowSegs: 6,

  // --- historical profile ---
  profileMinN: 3,
  /** cap -> exponential forgetting, adapts to new construction/detours */
  profileMaxN: 60,
  congestionRatio: 1.3,

  // --- model ---
  modelMinTrips: 20,

  // --- quota ---
  dailyBudgetPerOp: 10_000,
  /** the cron spreads this share of the day's position calls; on-demand refreshes use the rest */
  budgetSafety: 0.95,
  /** on-demand refreshes stop at this share of the daily quota */
  onDemandStop: 0.98,
};

/**
 * 정시 기준:
 *  - bis     (default): what regular bus apps show — BIS-style segment ETA (recent buses → history → 2 min)
 *  - nominal: N stops × nominalMinPerStop
 *  - hybrid : historical mean of the segment at that hour, nominal otherwise
 */
export type BaselineMode = 'bis' | 'nominal' | 'hybrid';

export function parseBaselineMode(v: string | undefined): BaselineMode {
  return v === 'nominal' || v === 'hybrid' ? v : 'bis';
}
