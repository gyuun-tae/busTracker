/**
 * 국토교통부 TAGO open APIs (data.go.kr). 10,000 calls/day per operation on a dev account.
 *   BusRouteInfoInqireService : getRouteNoList, getRouteInfoIem, getRouteAcctoThrghSttnList
 *   BusLcInfoInqireService    : getRouteAcctoBusLcList  (GPS positions)
 *   ArvlInfoInqireService     : getSttnAcctoArvlPrearngeInfoList (BIS arrival predictions at a stop)
 */
import type { FeedBus } from '../core/types';
import { asArray, getJson, num, routeNoMatchRank } from './http';
import type { ProviderArrival, ProviderRoute, ProviderStop, TransitProvider } from './types';

const BASE = 'https://apis.data.go.kr/1613000';

function items(json: any): any[] {
  const header = json?.response?.header;
  if (header && header.resultCode !== '00' && header.resultCode !== 0) {
    throw new Error(`TAGO ${header.resultCode}: ${header.resultMsg}`);
  }
  return asArray(json?.response?.body?.items?.item);
}

const hhmm = (s: unknown) => {
  const t = String(s ?? '').padStart(4, '0');
  return /^\d{4}$/.test(t) ? `${t.slice(0, 2)}:${t.slice(2)}` : undefined;
};

export function tagoProvider(serviceKey: string, cityCode: string, onCall: (op: string) => void): TransitProvider {
  const call = async (path: string, params: Record<string, string | number>) => {
    onCall(path.split('/').pop()!);
    return items(await getJson(`${BASE}/${path}`, { _type: 'json', cityCode, numOfRows: 1000, pageNo: 1, ...params }, serviceKey));
  };

  const toRoute = (r: any): ProviderRoute => ({
    providerRouteId: String(r.routeid),
    routeNo: String(r.routeno),
    startStop: r.startnodenm,
    endStop: r.endnodenm,
    firstTime: hhmm(r.startvehicletime),
    lastTime: hhmm(r.endvehicletime),
  });

  return {
    name: 'tago',
    async listRoutes() {
      return (await call('BusRouteInfoInqireService/getRouteNoList', {})).map(toRoute);
    },
    async getStopArrivals(stopId) {
      const list = await call('ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList', { nodeId: stopId });
      return list.map(
        (a): ProviderArrival => ({
          providerRouteId: String(a.routeid),
          routeNo: String(a.routeno),
          stopsAway: num(a.arrprevstationcnt),
          etaSec: num(a.arrtime),
        }),
      );
    },
    async findRoutes(routeNo) {
      const list = await call('BusRouteInfoInqireService/getRouteNoList', { routeNo });
      const ranked = list
        .map((r) => ({ r, rank: routeNoMatchRank(routeNo, String(r.routeno)) }))
        .filter((x) => x.rank >= 0)
        .sort((a, b) => a.rank - b.rank);
      const best = ranked.length ? ranked[0].rank : -1;
      const out: ProviderRoute[] = [];
      for (const { r } of ranked.filter((x) => x.rank === best)) {
        let intervalMin: number | undefined;
        try {
          const info = (await call('BusRouteInfoInqireService/getRouteInfoIem', { routeId: r.routeid }))[0];
          intervalMin = num(info?.intervaltime) || undefined;
        } catch {
          /* optional */
        }
        out.push({ ...toRoute(r), intervalMin });
      }
      return out;
    },
    async getStops(routeId) {
      const list = await call('BusRouteInfoInqireService/getRouteAcctoThrghSttnList', { routeId });
      return list
        .map(
          (s): ProviderStop => ({
            id: String(s.nodeid),
            ord: num(s.nodeord),
            name: String(s.nodenm ?? ''),
            arsId: s.nodeno != null ? String(s.nodeno) : undefined,
            lat: num(s.gpslati),
            lng: num(s.gpslong),
            dir: s.updowncd != null ? num(s.updowncd) : undefined,
          }),
        )
        .sort((a, b) => a.ord - b.ord);
    },
    async getBuses(routeId) {
      const list = await call('BusLcInfoInqireService/getRouteAcctoBusLcList', { routeId });
      return list.map(
        (b): FeedBus => ({
          vehicleNo: String(b.vehicleno),
          ord: num(b.nodeord),
          stopId: String(b.nodeid ?? ''),
          lat: num(b.gpslati) || undefined,
          lng: num(b.gpslong) || undefined,
        }),
      );
    },
  };
}
