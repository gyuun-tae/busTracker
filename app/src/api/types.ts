/**
 * busTracker API contract (server <-> app).
 * The app keeps an identical copy at app/src/api/types.ts. Change both together.
 *
 * Base URL: EXPO_PUBLIC_API_URL (e.g. https://bustracker.<account>.workers.dev). All endpoints are GET + JSON.
 *
 *   GET /api/health                     -> Health
 *   GET /api/regions                    -> RegionInfo[]
 *   GET /api/routes/:routeId            -> RouteDetail
 *   GET /api/routes/:routeId/live       -> RouteLive          (poll every minute; ?refresh = 새로고침)
 *   GET /api/routes/:routeId/stats      -> RouteStats
 *   GET /api/stops/search?q=<text>      -> StopSearchResult[]
 *   GET /api/stops/:stopId/arrivals     -> StopArrivals       (poll every minute; ?refresh = 새로고침)
 *
 * Every route of a region is listed. "tracked" routes are polled every minute by the server (빠름/정시/늦음,
 * history); the others are polled only while someone has them open (live / arrivals requests).
 *
 * routeId / stopId may contain ':' — always encodeURIComponent them in URLs.
 */

/** 빠름 / 정시 / 늦음 */
export type PunctualityLabel = 'early' | 'ontime' | 'late';

/**
 * observed  = measured from this bus's own recent segment times on the current trip (>= 3 segments)
 * predicted = not enough live data yet; label comes from the AI model trained on past trips
 * none      = nothing known yet
 */
export type LabelSource = 'observed' | 'predicted' | 'none';

export interface LabelInfo {
  label: PunctualityLabel | null;
  source: LabelSource;
  /** actual - baseline over the measured window, seconds. negative = faster than baseline */
  deviationSec?: number;
  /** actual / baseline over the measured window. < 1 = faster */
  paceRatio?: number;
  /** model class probabilities (present for predicted, and also for observed when the model has data) */
  probs?: Record<PunctualityLabel, number>;
  /** number of segments the observed label is based on */
  sampleSegments?: number;
  /** what the bus actually took over those segments, and what the 정시 기준 says they should take (seconds) */
  actualSec?: number;
  baselineSec?: number;
  /** how the 기준 is built: "bis" = what bus apps (KakaoMap, 광주 BIS) predicted for those segments,
   *  "nominal" = segments × nominalMinPerStop, "hybrid" = usual time of those segments */
  baselineMode?: 'bis' | 'nominal' | 'hybrid';
  nominalMinPerStop?: number;
}

export interface Health {
  ok: boolean;
  provider: 'tago' | 'gjbis' | 'mock';
  lastCollectAt: string | null;
  callsToday: number;
  dailyBudget: number;
  /** routes polled every minute (labels) */
  trackedRoutes: number;
  /** every registered route */
  allRoutes?: number;
  tripsRecorded: number;
  /** "bis" | "nominal" | "hybrid" — what 정시 is measured against */
  baselineMode?: string;
  /** recent collector errors (e.g. API key not active yet) */
  errors?: string[];
  model?: ModelQuality;
}

export interface RouteSummary {
  id: string;
  regionId: string;
  routeNo: string;
  startStop?: string;
  endStop?: string;
  firstTime?: string; // "05:30"
  lastTime?: string;  // "22:40"
  intervalMin?: number;
  /** polled every minute by the server -> 빠름/정시/늦음 for every bus. Others: only while open */
  tracked?: boolean;
}

export interface RegionInfo {
  id: string;           // "gwangju"
  name: string;         // "광주"
  center: { lat: number; lng: number };
  nominalMinPerStop: number; // 정시 기준: 정류장당 분 (default 2)
  routes: RouteSummary[];
}

export interface Stop {
  id: string;
  ord: number;          // 1-based order along the route (whole loop, both directions)
  name: string;
  arsId?: string;       // 정류장 번호 (5자리)
  lat: number;
  lng: number;
}

export interface RouteDetail extends RouteSummary {
  stops: Stop[];        // sorted by ord
  /** ord of the turnaround stop (회차지), if known */
  turnOrd?: number;
}

export interface LiveBus {
  vehicleNo: string;    // 차량번호, e.g. "광주71자1234"
  ord: number;          // ord of the stop the bus last passed / is at
  stopId: string;
  stopName: string;
  lat: number;
  lng: number;
  /** seconds since the bus reached `ord` */
  atStopSinceSec: number;
  lowFloor?: boolean;
  punctuality: LabelInfo;
}

export interface CongestedSegment {
  fromOrd: number;
  toOrd: number;
  /** recent travel time / usual travel time; >= 1.3 is shown as congested */
  ratio: number;
}

export interface RouteLive {
  routeId: string;
  tracked?: boolean;
  /** the source could not be polled just now (the last snapshot is returned) */
  error?: string;
  updatedAt: string;    // ISO time of the snapshot
  buses: LiveBus[];
  congestedSegments: CongestedSegment[];
}

export interface Arrival {
  routeId: string;
  routeNo: string;
  vehicleNo: string;
  busOrd: number;
  stopsAway: number;
  /** our corrected ETA (historical + real-time segment times + this bus's pace) */
  etaSec: number;
  /** 기준 ETA = what regular bus apps (KakaoMap, 광주 BIS, 전국 스마트 버스) show: BIS-style segment times */
  baselineEtaSec: number;
  /** simple ETA: stopsAway * nominalMinPerStop */
  nominalEtaSec: number;
  /** true = from our own tracking (label, corrected ETA); false = the BIS prediction only (no label) */
  analyzed?: boolean;
  punctuality: LabelInfo;
}

export interface StopArrivals {
  stop: { id: string; name: string; arsId?: string; direction?: string; lat: number; lng: number };
  updatedAt: string;
  /** every route that stops here (also those with no bus on the way right now) */
  routes: { routeId: string; routeNo: string; tracked?: boolean }[];
  arrivals: Arrival[];  // sorted by etaSec
  /** BIS arrivals could not be fetched just now */
  error?: string;
}

export interface StopSearchResult {
  id: string;
  name: string;
  arsId?: string;
  /** next stop buses head to from here ("○○ 방면"): tells apart same-name stops on opposite sides of the road */
  direction?: string;
  lat: number;
  lng: number;
  routes: { routeId: string; routeNo: string; ord: number }[];
}

export interface LabelCounts { early: number; ontime: number; late: number }

export interface RouteStats {
  routeId: string;
  routeNo: string;
  tripsCount: number;
  byLabel: LabelCounts;
  byHour: (LabelCounts & { hour: number; avgDeviationSec: number })[];
  byVehicle: (LabelCounts & { vehicleNo: string; trips: number; avgDeviationSec: number })[];
  /** segments that are usually slow, by hour (from historical profile) */
  slowSegments: { fromOrd: number; toOrd: number; fromName: string; toName: string; hour: number; ratio: number }[];
  /** measured average minutes per stop on this route (compare with nominalMinPerStop) */
  observedMinPerStop?: number;
  /** AI forecast for buses dispatched in the coming hours (vehicle unknown yet) */
  forecast?: { hour: number; probs: Record<PunctualityLabel, number> }[];
  /** model quality, measured on trips it had not seen yet (prequential) */
  model?: ModelQuality;
}

export interface ModelQuality {
  trainedTrips: number;
  evaluatedTrips: number;
  accuracy: number | null;
  /** accuracy of always guessing the most common label — the model should beat this */
  baselineAccuracy: number | null;
}
