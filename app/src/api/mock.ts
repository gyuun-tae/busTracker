/**
 * Built-in mock API (used when EXPO_PUBLIC_API_URL is empty or EXPO_PUBLIC_USE_MOCK=1).
 * Everything here is a fixture: plausible Gwangju geometry, deterministic per route,
 * and bus positions derived from Date.now() so polling shows motion.
 */
import type { ApiClient } from './client';
import type {
  Arrival,
  CongestedSegment,
  Health,
  LabelInfo,
  LiveBus,
  PunctualityLabel,
  RegionInfo,
  RouteDetail,
  RouteLive,
  RouteStats,
  RouteSummary,
  Stop,
  StopArrivals,
  StopSearchResult,
} from './types';

const REGION_ID = 'gwangju';
const NOMINAL_MIN_PER_STOP = 2;
/** average real segment time in the mock (s) */
const SEG_SEC = 105;

// ---------------------------------------------------------------- helpers
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed: string) {
  let x = hash(seed) || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 1_000_000) / 1_000_000;
  };
}
const delay = <T>(v: T, ms = 120 + Math.random() * 180) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(structuredCloneSafe(v)), ms));
function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

// ---------------------------------------------------------------- geometry
type Landmark = { name: string; lat: number; lng: number };
const L: Record<string, Landmark> = {
  songjeongStn: { name: '광주송정역', lat: 35.1374, lng: 126.7935 },
  hanam: { name: '하남산단', lat: 35.1905, lng: 126.8005 },
  suwan: { name: '수완지구', lat: 35.1925, lng: 126.823 },
  cheomdan: { name: '첨단2동', lat: 35.22, lng: 126.845 },
  sangmu: { name: '광주시청', lat: 35.1601, lng: 126.8515 },
  kdj: { name: '김대중컨벤션센터', lat: 35.147, lng: 126.841 },
  hwajeong: { name: '화정역', lat: 35.151, lng: 126.871 },
  usquare: { name: '광주종합버스터미널', lat: 35.16, lng: 126.879 },
  gwangcheon: { name: '광천사거리', lat: 35.162, lng: 126.884 },
  nongseong: { name: '농성역', lat: 35.153, lng: 126.889 },
  unam: { name: '운암동', lat: 35.172, lng: 126.88 },
  yongbong: { name: '용봉동', lat: 35.181, lng: 126.899 },
  jnu: { name: '전남대후문', lat: 35.179, lng: 126.905 },
  bukgu: { name: '북구청', lat: 35.174, lng: 126.912 },
  gjStn: { name: '광주역', lat: 35.165, lng: 126.909 },
  daein: { name: '대인시장', lat: 35.153, lng: 126.918 },
  geumnam: { name: '금남로4가', lat: 35.1495, lng: 126.9145 },
  acc: { name: '국립아시아문화전당', lat: 35.1468, lng: 126.92 },
  chosun: { name: '조선대학교', lat: 35.141, lng: 126.931 },
  sansu: { name: '산수오거리', lat: 35.154, lng: 126.93 },
  jiwon: { name: '지원동', lat: 35.117, lng: 126.945 },
  baegun: { name: '백운광장', lat: 35.134, lng: 126.901 },
  bongseon: { name: '봉선동', lat: 35.127, lng: 126.913 },
  jinwol: { name: '진월동', lat: 35.119, lng: 126.892 },
  pungam: { name: '풍암지구', lat: 35.127, lng: 126.878 },
  ilgok: { name: '일곡지구', lat: 35.206, lng: 126.896 },
  malbau: { name: '말바우시장', lat: 35.176, lng: 126.926 },
  gakhwa: { name: '각화동', lat: 35.182, lng: 126.937 },
};

const NAME_POOL = [
  '양동시장', '돌고개', '유덕동', '쌍촌역', '운천역', '상무역', '치평동', '내방역', '남광주시장',
  '학동', '소태역', '신안사거리', '중흥동', '우산동', '두암동', '풍향동', '동운고가', '서방사거리',
  '계림오거리', '광주고', '광주교대', '대성여고', '주월동', '월산동', '방림동', '양림동', '사직공원',
  '광주공원', '무진중', '금호지구', '매월동', '송정공원', '신창동', '신가동', '월곡동', '첨단중앙',
  '비아', '오치동', '문흥동', '동림동', '삼각동', '매곡동', '문화동', '광주여고', '효천역', '송하동',
  '백운동', '노대동', '광주대', '풍암호수', '마륵동', '벽진동', '서창동', '유촌동', '동천동', '치평역',
  '지하철공사구간', '임동', '광주천', '전남여고', '수기동', '충장로', '산월동', '장덕동', '흑석사거리',
];

/** stable, mostly-unique names for intermediate stops */
const poolNames = new Map<string, string>(); // key -> name
const usedNames = new Set<string>();
function poolName(key: string): string {
  const known = poolNames.get(key);
  if (known) return known;
  const start = hash(key) % NAME_POOL.length;
  let name = '';
  for (let i = 0; i < NAME_POOL.length; i++) {
    const cand = NAME_POOL[(start + i) % NAME_POOL.length];
    if (!usedNames.has(cand) && !Object.values(L).some((l) => l.name === cand)) {
      name = cand;
      break;
    }
  }
  if (!name) name = `${NAME_POOL[start]}입구`;
  usedNames.add(name);
  poolNames.set(key, name);
  return name;
}

interface StopRec {
  id: string;
  name: string;
  arsId: string;
  lat: number;
  lng: number;
}
const STOPS = new Map<string, StopRec>();

function stopId(key: string) {
  // contains ':' on purpose, to exercise encodeURIComponent
  return `${REGION_ID}:ST${(hash(key) % 900000) + 100000}`;
}
function registerStop(key: string, name: string, lat: number, lng: number): StopRec {
  const id = stopId(key);
  let s = STOPS.get(id);
  if (!s) {
    s = { id, name, arsId: String((hash(key + '#ars') % 90000) + 10000), lat, lng };
    STOPS.set(id, s);
  }
  return s;
}

interface RouteDef {
  routeNo: string;
  path: (keyof typeof L)[];
  /** intermediate stops between consecutive landmarks */
  between: number;
  firstTime: string;
  lastTime: string;
  intervalMin: number;
}
const ROUTE_DEFS: RouteDef[] = [
  { routeNo: '30', path: ['songjeongStn', 'suwan', 'unam', 'gwangcheon', 'usquare', 'nongseong', 'geumnam', 'chosun'], between: 1, firstTime: '05:30', lastTime: '22:40', intervalMin: 12 },
  { routeNo: '57', path: ['cheomdan', 'yongbong', 'jnu', 'bukgu', 'gjStn', 'daein', 'acc', 'chosun', 'jiwon'], between: 1, firstTime: '05:40', lastTime: '22:30', intervalMin: 15 },
  { routeNo: '24', path: ['ilgok', 'yongbong', 'jnu', 'gjStn', 'daein', 'geumnam', 'baegun', 'bongseon', 'jinwol'], between: 1, firstTime: '05:50', lastTime: '22:20', intervalMin: 14 },
  { routeNo: '08', path: ['sangmu', 'kdj', 'hwajeong', 'nongseong', 'baegun', 'bongseon'], between: 2, firstTime: '06:00', lastTime: '22:00', intervalMin: 18 },
  { routeNo: '07', path: ['pungam', 'jinwol', 'baegun', 'acc', 'sansu', 'gakhwa'], between: 2, firstTime: '06:00', lastTime: '21:50', intervalMin: 20 },
  { routeNo: '788', path: ['songjeongStn', 'kdj', 'sangmu', 'hwajeong', 'usquare', 'unam', 'yongbong', 'cheomdan'], between: 1, firstTime: '05:20', lastTime: '23:00', intervalMin: 10 },
];

interface RouteRec {
  summary: RouteSummary;
  detail: RouteDetail;
  def: RouteDef;
}

function buildRoute(def: RouteDef): RouteRec {
  const id = `${REGION_ID}:${def.routeNo}`;
  // outbound points: landmark, intermediates..., landmark, ...
  type P = { key: string; name: string; lat: number; lng: number; landmark?: string };
  const out: P[] = [];
  for (let i = 0; i < def.path.length; i++) {
    const a = L[def.path[i]];
    out.push({ key: def.path[i], name: a.name, lat: a.lat, lng: a.lng, landmark: def.path[i] });
    if (i === def.path.length - 1) break;
    const b = L[def.path[i + 1]];
    const pairKey = `${def.path[i]}>${def.path[i + 1]}`;
    for (let k = 1; k <= def.between; k++) {
      const t = k / (def.between + 1);
      const r = rng(pairKey + k);
      out.push({
        key: `${pairKey}#${k}`,
        name: poolName(`${pairKey}#${k}`),
        lat: a.lat + (b.lat - a.lat) * t + (r() - 0.5) * 0.004,
        lng: a.lng + (b.lng - a.lng) * t + (r() - 0.5) * 0.004,
      });
    }
  }
  // return trip: reverse, skipping the turnaround landmark and the origin
  const back: P[] = out
    .slice(1, -1)
    .reverse()
    .map((p) => ({ ...p }));
  const seq = [...out, ...back];
  const n = seq.length;
  const stops: Stop[] = seq.map((p, idx) => {
    const prev = seq[(idx - 1 + n) % n];
    const next = seq[(idx + 1) % n];
    const eastbound = next.lng - prev.lng >= 0;
    const isReturn = idx >= out.length;
    // directional stop pairs: landmarks by heading, intermediates by travel direction
    const key = p.landmark ? `${p.landmark}|${eastbound ? 'A' : 'B'}` : `${p.key}|${isReturn ? 'R' : 'F'}`;
    const off = (p.landmark ? !eastbound : isReturn) ? 0.00018 : 0;
    const rec = registerStop(key, p.name, p.lat + off, p.lng + off);
    return { id: rec.id, ord: idx + 1, name: rec.name, arsId: rec.arsId, lat: rec.lat, lng: rec.lng };
  });
  const summary: RouteSummary = {
    id,
    regionId: REGION_ID,
    routeNo: def.routeNo,
    startStop: L[def.path[0]].name,
    endStop: L[def.path[def.path.length - 1]].name,
    firstTime: def.firstTime,
    lastTime: def.lastTime,
    intervalMin: def.intervalMin,
  };
  return { summary, def, detail: { ...summary, stops, turnOrd: out.length } };
}

const ROUTES = new Map<string, RouteRec>();
for (const def of ROUTE_DEFS) {
  const r = buildRoute(def);
  ROUTES.set(r.summary.id, r);
}

function getRoute(routeId: string): RouteRec {
  const r = ROUTES.get(routeId);
  if (!r) throw new Error(`노선을 찾을 수 없습니다: ${routeId}`);
  return r;
}

// ---------------------------------------------------------------- live buses
const PACES: Record<PunctualityLabel, number> = { early: 0.8, ontime: 1.0, late: 1.28 };
const LABEL_ORDER: PunctualityLabel[] = ['early', 'ontime', 'late'];

function vehicleNo(seed: string) {
  const h = hash(seed);
  const kinds = ['자', '아', '바', '사'];
  return `광주7${h % 10}${kinds[(h >>> 4) % 4]}${String((h >>> 8) % 10000).padStart(4, '0')}`;
}

function probsFor(label: PunctualityLabel, seed: string): Record<PunctualityLabel, number> {
  const r = rng(seed);
  const main = 0.5 + r() * 0.35;
  const rest = 1 - main;
  const split = r();
  const others = LABEL_ORDER.filter((l) => l !== label);
  const p = { early: 0, ontime: 0, late: 0 } as Record<PunctualityLabel, number>;
  p[label] = main;
  p[others[0]] = rest * split;
  p[others[1]] = rest * (1 - split);
  for (const k of LABEL_ORDER) p[k] = Math.round(p[k] * 100) / 100;
  return p;
}

interface SimBus {
  vehicleNo: string;
  pace: number;
  trueLabel: PunctualityLabel;
  /** fractional stop index 0..n */
  pos: number;
  lowFloor: boolean;
  unknown: boolean;
  /** demo: this bus had collection gaps, so it stays model-predicted */
  gappy: boolean;
}

function simulate(rec: RouteRec, now = Date.now()): SimBus[] {
  const n = rec.detail.stops.length;
  const loopSec = n * SEG_SEC;
  const count = Math.max(3, Math.min(7, Math.round(loopSec / (rec.def.intervalMin * 60))));
  const t = now / 1000;
  const buses: SimBus[] = [];
  const h = hash(rec.summary.id);
  for (let i = 0; i < count; i++) {
    const trueLabel = LABEL_ORDER[(i + h) % 3];
    const pace = PACES[trueLabel] * (0.97 + ((hash(rec.summary.id + i) % 7) / 100));
    const phase = (i * n) / count;
    const pos = (((phase + t / (SEG_SEC * pace)) % n) + n) % n;
    buses.push({
      vehicleNo: vehicleNo(rec.summary.id + ':' + i),
      pace,
      trueLabel,
      pos,
      lowFloor: hash(rec.summary.id + 'lf' + i) % 3 === 0,
      unknown: i === count - 1 && count >= 5,
      gappy: i === 1,
    });
  }
  return buses;
}

function labelFor(rec: RouteRec, b: SimBus, ord: number): LabelInfo {
  const segsDone = ord - 1; // trip starts at ord 1
  if (b.unknown && segsDone < 2) return { label: null, source: 'none' };
  if (segsDone < 3 || b.gappy) {
    return {
      label: b.trueLabel,
      source: 'predicted',
      probs: probsFor(b.trueLabel, b.vehicleNo + rec.summary.id),
    };
  }
  const sample = Math.min(segsDone, 10);
  return {
    label: b.trueLabel,
    source: 'observed',
    deviationSec: Math.round((b.pace - 1) * SEG_SEC * sample),
    paceRatio: Math.round(b.pace * 100) / 100,
    sampleSegments: sample,
    probs: hash(b.vehicleNo) % 2 === 0 ? probsFor(b.trueLabel, b.vehicleNo) : undefined,
  };
}

function liveBuses(rec: RouteRec, now = Date.now()): { bus: LiveBus; sim: SimBus }[] {
  const stops = rec.detail.stops;
  const n = stops.length;
  return simulate(rec, now)
    .map((b) => {
      const idx = Math.floor(b.pos);
      const frac = b.pos - idx;
      const s = stops[idx];
      const nx = stops[(idx + 1) % n];
      const bus: LiveBus = {
        vehicleNo: b.vehicleNo,
        ord: s.ord,
        stopId: s.id,
        stopName: s.name,
        lat: s.lat + (nx.lat - s.lat) * frac,
        lng: s.lng + (nx.lng - s.lng) * frac,
        atStopSinceSec: Math.round(frac * SEG_SEC * b.pace),
        lowFloor: b.lowFloor,
        punctuality: labelFor(rec, b, s.ord),
      };
      return { bus, sim: b };
    })
    .sort((a, b) => a.bus.ord - b.bus.ord);
}

function congested(rec: RouteRec, now = Date.now()): CongestedSegment[] {
  const n = rec.detail.stops.length;
  // segments change every 10 minutes
  const r = rng(rec.summary.id + Math.floor(now / 600_000));
  const segs: CongestedSegment[] = [];
  const k = 1 + Math.floor(r() * 3);
  for (let i = 0; i < k; i++) {
    const from = 1 + Math.floor(r() * (n - 3));
    const len = 1 + Math.floor(r() * 3);
    segs.push({ fromOrd: from, toOrd: Math.min(n, from + len), ratio: Math.round((1.3 + r() * 0.8) * 100) / 100 });
  }
  return segs.sort((a, b) => a.fromOrd - b.fromOrd);
}

// ---------------------------------------------------------------- stats
function stats(rec: RouteRec): RouteStats {
  const r = rng('stats' + rec.summary.id);
  const lateBias = 0.2 + r() * 0.25;
  const byHour: RouteStats['byHour'] = [];
  const total = { early: 0, ontime: 0, late: 0 };
  for (let hour = 5; hour <= 23; hour++) {
    const rush = hour === 8 || hour === 18 || hour === 7 || hour === 17 || hour === 19;
    const trips = Math.round((rush ? 14 : 8) + r() * 6);
    const lateShare = Math.min(0.75, lateBias + (rush ? 0.25 : 0) + (r() - 0.5) * 0.1);
    const earlyShare = Math.max(0.05, (hour < 7 || hour > 21 ? 0.35 : 0.15) + (r() - 0.5) * 0.1);
    const late = Math.round(trips * lateShare);
    const early = Math.min(trips - late, Math.round(trips * earlyShare));
    const ontime = trips - late - early;
    total.early += early;
    total.ontime += ontime;
    total.late += late;
    byHour.push({ hour, early, ontime, late, avgDeviationSec: Math.round((lateShare - earlyShare) * 420 + (r() - 0.5) * 60) });
  }
  const vehicles = simulate(rec).map((b) => b.vehicleNo);
  for (let i = 0; i < 4; i++) vehicles.push(vehicleNo(rec.summary.id + ':spare' + i));
  const byVehicle: RouteStats['byVehicle'] = vehicles
    .map((v) => {
      const vr = rng(v);
      const trips = 8 + Math.floor(vr() * 30);
      const bias = vr() - 0.5;
      const late = Math.round(trips * Math.max(0, 0.3 + bias * 0.6));
      const early = Math.round(trips * Math.max(0, 0.25 - bias * 0.5));
      const ontime = Math.max(0, trips - late - early);
      return { vehicleNo: v, trips, early, ontime, late, avgDeviationSec: Math.round(bias * 360) };
    })
    .sort((a, b) => a.avgDeviationSec - b.avgDeviationSec);
  const stops = rec.detail.stops;
  const slowSegments: RouteStats['slowSegments'] = [];
  for (let i = 0; i < 4; i++) {
    const from = 1 + Math.floor(r() * (stops.length - 2));
    const hour = [8, 18, 13, 17, 7][Math.floor(r() * 5)];
    slowSegments.push({
      fromOrd: from,
      toOrd: from + 1,
      fromName: stops[from - 1].name,
      toName: stops[from].name,
      hour,
      ratio: Math.round((1.35 + r() * 0.9) * 100) / 100,
    });
  }
  slowSegments.sort((a, b) => b.ratio - a.ratio);
  const nowHour = new Date().getHours();
  const forecast: NonNullable<RouteStats['forecast']> = [];
  for (let k = 0; k < 4; k++) {
    const hour = (nowHour + k) % 24;
    const hb = byHour.find((x) => x.hour === hour);
    const label: PunctualityLabel =
      hb && hb.late > hb.ontime ? 'late' : hb && hb.early > hb.ontime ? 'early' : 'ontime';
    forecast.push({ hour, probs: probsFor(label, rec.summary.id + 'fc' + hour) });
  }
  const trained = total.early + total.ontime + total.late;
  return {
    routeId: rec.summary.id,
    routeNo: rec.summary.routeNo,
    tripsCount: total.early + total.ontime + total.late,
    byLabel: total,
    byHour,
    byVehicle,
    slowSegments,
    observedMinPerStop: Math.round(((SEG_SEC * (1 + lateBias * 0.3)) / 60) * 100) / 100,
    forecast,
    model: {
      trainedTrips: trained,
      evaluatedTrips: Math.round(trained * 0.3),
      accuracy: Math.round((0.62 + r() * 0.12) * 100) / 100,
      baselineAccuracy: Math.round((0.45 + r() * 0.08) * 100) / 100,
    },
  };
}

// ---------------------------------------------------------------- arrivals
function arrivals(stopRecId: string): StopArrivals {
  const s = STOPS.get(stopRecId);
  if (!s) throw new Error(`정류장을 찾을 수 없습니다: ${stopRecId}`);
  const now = Date.now();
  const list: Arrival[] = [];
  for (const rec of ROUTES.values()) {
    const target = rec.detail.stops.find((st) => st.id === s.id);
    if (!target) continue;
    const n = rec.detail.stops.length;
    for (const { bus, sim } of liveBuses(rec, now)) {
      // stops still to go along the loop
      const stopsAway = (target.ord - bus.ord + n) % n;
      if (stopsAway === 0 || stopsAway > 15) continue;
      const remaining = stopsAway * SEG_SEC * sim.pace - bus.atStopSinceSec;
      list.push({
        routeId: rec.summary.id,
        routeNo: rec.summary.routeNo,
        vehicleNo: bus.vehicleNo,
        busOrd: bus.ord,
        stopsAway,
        etaSec: Math.max(20, Math.round(remaining)),
        baselineEtaSec: Math.max(20, Math.round(stopsAway * SEG_SEC - bus.atStopSinceSec)),
        nominalEtaSec: stopsAway * NOMINAL_MIN_PER_STOP * 60,
        punctuality: bus.punctuality,
      });
    }
  }
  list.sort((a, b) => a.etaSec - b.etaSec);
  return {
    stop: { id: s.id, name: s.name, arsId: s.arsId, lat: s.lat, lng: s.lng },
    updatedAt: new Date(now).toISOString(),
    routes: [...ROUTES.values()]
      .filter((rec) => rec.detail.stops.some((st) => st.id === s.id))
      .map((rec) => ({ routeId: rec.summary.id, routeNo: rec.summary.routeNo })),
    arrivals: list,
  };
}

// ---------------------------------------------------------------- client
const STARTED = Date.now();

export function createMockClient(): ApiClient {
  return {
    health: () =>
      delay<Health>({
        ok: true,
        provider: 'mock',
        lastCollectAt: new Date(Math.floor(Date.now() / 60000) * 60000).toISOString(),
        callsToday: 300 + Math.floor((Date.now() - STARTED) / 60000) * ROUTES.size,
        dailyBudget: 10000,
        trackedRoutes: ROUTES.size,
        tripsRecorded: 1284,
        baselineMode: 'hybrid',
        errors: ['[예시] 12:03 TAGO API 응답 지연 (재시도 후 정상)'],
        model: { trainedTrips: 1284, evaluatedTrips: 402, accuracy: 0.68, baselineAccuracy: 0.49 },
      }),
    regions: () =>
      delay<RegionInfo[]>([
        {
          id: REGION_ID,
          name: '광주',
          center: { lat: 35.1595, lng: 126.8526 },
          nominalMinPerStop: NOMINAL_MIN_PER_STOP,
          routes: [...ROUTES.values()].map((r) => r.summary),
        },
      ]),
    route: async (id) => delay(getRoute(id).detail),
    routeLive: async (id) => {
      const rec = getRoute(id);
      const now = Date.now();
      return delay<RouteLive>({
        routeId: id,
        updatedAt: new Date(now).toISOString(),
        buses: liveBuses(rec, now).map((b) => b.bus),
        congestedSegments: congested(rec, now),
      });
    },
    routeStats: async (id) => delay(stats(getRoute(id))),
    searchStops: async (q) => {
      const query = q.trim();
      if (!query) return delay<StopSearchResult[]>([]);
      const results: StopSearchResult[] = [];
      for (const s of STOPS.values()) {
        if (!s.name.includes(query) && !s.arsId.startsWith(query)) continue;
        const routes: StopSearchResult['routes'] = [];
        for (const rec of ROUTES.values()) {
          const st = rec.detail.stops.find((x) => x.id === s.id);
          if (st) routes.push({ routeId: rec.summary.id, routeNo: rec.summary.routeNo, ord: st.ord });
        }
        results.push({ id: s.id, name: s.name, arsId: s.arsId, lat: s.lat, lng: s.lng, routes });
        if (results.length >= 40) break;
      }
      results.sort((a, b) => a.name.localeCompare(b.name, 'ko') || b.routes.length - a.routes.length);
      return delay(results);
    },
    stopArrivals: async (id) => delay(arrivals(id)),
  };
}
