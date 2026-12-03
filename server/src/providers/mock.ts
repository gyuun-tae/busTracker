/**
 * Simulated Gwangju routes for development and evaluation (no API key needed).
 *
 * Ground truth built into the simulation (so we can check whether the system recovers it):
 *   - every vehicle has a hidden pace bias (some drivers/buses are consistently fast or slow)
 *   - rush hours (07–09, 17–19) slow everything by 25%
 *   - a "subway construction" stretch of 4 segments per route is 2.0× slower in rush hours, 1.3× otherwise
 *   - random day-level and per-segment noise
 * Positions are a pure function of time, so the Worker can serve them statelessly.
 */
import type { FeedBus } from '../core/types';
import { kstHour, kstMidnight } from '../core/time';
import type { ProviderRoute, ProviderStop, TransitProvider } from './types';

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLACES = [
  '광주역', '금남로4가', '충장로', '문화전당', '양동시장', '상무지구', '광주시청', '운천저수지', '풍암지구', '첨단지구',
  '수완지구', '전남대후문', '조선대', '호남대', '광주송정역', '하남산단', '말바우시장', '두암동', '운암동', '동운동',
  '용봉동', '북구청', '서구청', '남구청', '백운광장', '진월동', '효덕동', '월산동', '농성역', '화정역',
  '쌍촌역', '염주체육관', '종합버스터미널', '유스퀘어', '챔피언스필드', '무등산입구', '지산유원지', '산수동', '계림동', '동명동',
];
const SUFFIX = ['', '입구', '사거리', '앞', '정류장', '삼거리'];

export interface MockRoute {
  routeNo: string;
  providerRouteId: string;
  stops: ProviderStop[];
  segDist: number[];
  vehicles: { no: string; bias: number }[];
  intervalMin: number;
  firstDepMin: number;
  lastDepMin: number;
  construction: [number, number];
}

const cache = new Map<string, MockRoute>();

function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dy = (a.lat - b.lat) * 111_000;
  const dx = (a.lng - b.lng) * 91_000;
  return Math.sqrt(dx * dx + dy * dy);
}

export function mockRoute(routeNo: string): MockRoute {
  const hit = cache.get(routeNo);
  if (hit) return hit;
  const r = rng(hash('route' + routeNo));
  const nOut = 18 + Math.floor(r() * 10);
  let lat = 35.12 + r() * 0.08;
  let lng = 126.81 + r() * 0.1;
  let heading = r() * Math.PI * 2;
  const out: { lat: number; lng: number; name: string }[] = [];
  const base = Math.floor(r() * PLACES.length);
  for (let i = 0; i < nOut; i++) {
    out.push({ lat, lng, name: PLACES[(base + i * 7) % PLACES.length] + SUFFIX[(base + i) % SUFFIX.length] });
    heading += (r() - 0.5) * 0.9;
    const step = 0.0035 + r() * 0.0025;
    lat += Math.cos(heading) * step;
    lng += Math.sin(heading) * step * 1.2;
    if (lat < 35.1 || lat > 35.23) heading = Math.PI - heading;
    if (lng < 126.78 || lng > 126.95) heading = -heading;
  }
  const back = [...out].reverse().map((p) => ({ lat: p.lat + 0.0002, lng: p.lng + 0.0002, name: p.name + '(건너편)' }));
  const all = [...out, ...back];
  const stops: ProviderStop[] = all.map((p, i) => ({
    id: `MOCK${routeNo}_${i + 1}`,
    ord: i + 1,
    name: p.name,
    arsId: String(10000 + ((hash(routeNo) + i * 37) % 89999)),
    lat: Math.round(p.lat * 1e6) / 1e6,
    lng: Math.round(p.lng * 1e6) / 1e6,
    dir: i < nOut ? 0 : 1,
  }));
  const segDist = [0];
  for (let i = 1; i < stops.length; i++) segDist[i] = distM(stops[i - 1], stops[i]);
  const intervalMin = 8 + Math.floor(r() * 8);
  const loopMin = (stops.length * 115) / 60;
  // enough vehicles that the same bus never runs two dispatches at once (even slow bus + rush + construction)
  const pool = Math.ceil((loopMin * 2) / intervalMin) + 1;
  const biases = [0.82, 0.9, 1, 1, 1, 1.1, 1.2];
  const vehicles = Array.from({ length: pool }, (_, i) => ({
    no: `광주7${Math.floor(r() * 10)}자${String(1000 + Math.floor(r() * 9000))}`,
    bias: biases[(hash(routeNo + i) >>> 3) % biases.length],
  }));
  const c0 = Math.max(2, Math.floor(nOut / 2) - 2);
  const m: MockRoute = {
    routeNo,
    providerRouteId: `MOCK${routeNo}`,
    stops,
    segDist,
    vehicles,
    intervalMin,
    firstDepMin: 5 * 60 + 30,
    lastDepMin: 22 * 60 + 30,
    construction: [c0, c0 + 3],
  };
  cache.set(routeNo, m);
  return m;
}

/** ground-truth segment time (seconds) for one dispatch */
function segTime(m: MockRoute, ord: number, ts: number, dispatchSeed: number, bias: number): number {
  const h = kstHour(ts);
  const rush = (h >= 7 && h < 9) || (h >= 17 && h < 19);
  let t = m.segDist[ord] / 5.2 + 22; // ~19 km/h + dwell
  if (rush) t *= 1.25;
  if (ord >= m.construction[0] && ord <= m.construction[1]) t *= rush ? 2.0 : 1.3;
  t *= bias;
  const noise = rng(dispatchSeed * 131 + ord)();
  t *= 0.85 + noise * 0.3;
  return t;
}

export interface MockDispatch {
  vehicleNo: string;
  bias: number;
  start: number;
  /** arrival[ord] = epoch ms at stop ord (1-based) */
  arrival: number[];
}

/** all dispatches of the KST service day containing ts */
export function mockDispatches(m: MockRoute, ts: number): MockDispatch[] {
  const midnight = kstMidnight(ts);
  const dayFactor = 0.95 + rng(hash(m.routeNo + midnight))() * 0.1;
  const out: MockDispatch[] = [];
  let k = 0;
  for (let t = m.firstDepMin; t <= m.lastDepMin; t += m.intervalMin, k++) {
    const v = m.vehicles[k % m.vehicles.length];
    const start = midnight + t * 60_000;
    const arrival = [0, start];
    const seed = hash(m.routeNo + start);
    for (let ord = 1; ord < m.stops.length; ord++) {
      arrival[ord + 1] = arrival[ord] + segTime(m, ord, arrival[ord], seed, v.bias * dayFactor) * 1000;
    }
    out.push({ vehicleNo: v.no, bias: v.bias, start, arrival });
  }
  return out;
}

export function mockFeed(m: MockRoute, now: number): FeedBus[] {
  const feed: FeedBus[] = [];
  for (const d of mockDispatches(m, now)) {
    const n = m.stops.length;
    if (now < d.start || now >= d.arrival[n]) continue;
    let ord = 1;
    while (ord < n && d.arrival[ord + 1] <= now) ord++;
    const a = m.stops[ord - 1];
    const b = m.stops[Math.min(ord, n - 1)];
    const f = ord < n ? Math.min(1, (now - d.arrival[ord]) / (d.arrival[ord + 1] - d.arrival[ord])) : 0;
    feed.push({
      vehicleNo: d.vehicleNo,
      ord,
      stopId: a.id,
      lat: a.lat + (b.lat - a.lat) * f,
      lng: a.lng + (b.lng - a.lng) * f,
      lowFloor: hash(d.vehicleNo) % 3 === 0,
    });
  }
  return feed;
}

export function mockProvider(): TransitProvider {
  return {
    name: 'mock',
    async findRoutes(routeNo): Promise<ProviderRoute[]> {
      const m = mockRoute(routeNo);
      return [
        {
          providerRouteId: m.providerRouteId,
          routeNo,
          startStop: m.stops[0].name,
          endStop: m.stops[m.stops.length / 2 - 1].name,
          firstTime: '05:30',
          lastTime: '22:30',
          intervalMin: m.intervalMin,
        },
      ];
    },
    async getStops(id) {
      return mockRoute(id.replace(/^MOCK/, '')).stops;
    },
    async getBuses(id) {
      return mockFeed(mockRoute(id.replace(/^MOCK/, '')), Date.now());
    },
  };
}
