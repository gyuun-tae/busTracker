/**
 * Regions and tuning knobs. To add a region: append a RegionConfig. To add a route: append its number to
 * trackedRouteNos (synced automatically by the next cron run) or call POST /api/admin/routes.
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
  /** real-time segment observations kept this long */
  recentWindowMs: 40 * 60_000,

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
  budgetSafety: 0.9,
};

export type BaselineMode = 'nominal' | 'hybrid';
