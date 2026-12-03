/**
 * 광주 BIS open API (전남광주통합특별시_광주버스정보, data.go.kr/data/15157923).
 * Dev accounts get only 100 calls/day per operation, so this is NOT suitable for per-minute polling until an
 * operating-account quota increase is approved. Positions have no GPS: bus coordinates come from the stop list.
 * Field names follow the portal's swagger; unknown variants are handled leniently. Verify with a live key.
 */
import type { FeedBus } from '../core/types';
import { getJson, num, routeNoMatchRank } from './http';
import type { ProviderRoute, ProviderStop, TransitProvider } from './types';

const BASE = 'https://apis.data.go.kr/6290000/gj_bis';

/** finds the first array of row objects anywhere in RESPONSE > ... > ITEM */
function rows(json: any): any[] {
  const res = json?.RESPONSE ?? json?.response ?? json;
  const code = res?.RESULT?.RESULT_CODE;
  if (code && code !== 'SUCCESS' && code !== '00' && code !== '0') throw new Error(`GJBIS ${code}: ${res?.RESULT?.RESULT_MSG}`);
  const stack = [res];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      if (cur.length && typeof cur[0] === 'object' && !Array.isArray(cur[0])) return cur;
      continue;
    }
    if (cur.ITEM) return Array.isArray(cur.ITEM) ? cur.ITEM : [cur.ITEM];
    stack.push(...Object.values(cur));
  }
  return [];
}

const first = (o: any, keys: string[]) => keys.map((k) => o?.[k]).find((v) => v != null && v !== '');

export function gjbisProvider(serviceKey: string, onCall: (op: string) => void): TransitProvider {
  const call = async (op: string, params: Record<string, string | number> = {}) => {
    onCall(op);
    return rows(await getJson(`${BASE}/${op}`, { resultType: 'json', ...params }, serviceKey));
  };
  const stopCache = new Map<string, ProviderStop[]>();

  const provider: TransitProvider = {
    name: 'gjbis',
    async findRoutes(routeNo) {
      const all = await call('lineInfo');
      const ranked = all
        .map((r) => ({ r, rank: routeNoMatchRank(routeNo, String(first(r, ['LINE_NAME', 'SHORT_LINE_NAME']) ?? '')) }))
        .filter((x) => x.rank >= 0)
        .sort((a, b) => a.rank - b.rank);
      const best = ranked[0]?.rank;
      return ranked
        .filter((x) => x.rank === best)
        .map(
          ({ r }): ProviderRoute => ({
            providerRouteId: String(r.LINE_ID),
            routeNo: String(first(r, ['LINE_NAME', 'SHORT_LINE_NAME'])),
            startStop: first(r, ['DIR_UP_NAME']),
            endStop: first(r, ['DIR_DOWN_NAME']),
            firstTime: first(r, ['FIRST_RUN_TIME']),
            lastTime: first(r, ['LAST_RUN_TIME']),
            intervalMin: num(first(r, ['RUN_INTERVAL'])) || undefined,
          }),
        );
    },
    async getStops(lineId) {
      const list = await call('lineStationInfo', { LINE_ID: lineId });
      const stops = list.map(
        (s, i): ProviderStop => ({
          id: String(s.BUSSTOP_ID),
          ord: num(first(s, ['BUSSTOP_SEQ', 'STATION_SEQ', 'STOP_SEQ', 'SEQ'])) || i + 1,
          name: String(s.BUSSTOP_NAME ?? ''),
          arsId: s.ARS_ID != null ? String(s.ARS_ID) : undefined,
          lat: num(s.LATITUDE),
          lng: num(s.LONGITUDE),
          dir: s.RETURN_FLAG != null ? num(s.RETURN_FLAG) : undefined,
        }),
      );
      stops.sort((a, b) => a.ord - b.ord);
      stopCache.set(lineId, stops);
      return stops;
    },
    async getBuses(lineId) {
      const list = await call('busLocationInfo', { LINE_ID: lineId });
      const stops = stopCache.get(lineId) ?? [];
      return list.map((b): FeedBus => {
        const stopId = String(first(b, ['CURR_STOP_ID']) ?? '');
        const seq = num(first(b, ['SEQ', 'BUSSTOP_SEQ']));
        const stop = stops.find((s) => s.ord === seq) ?? stops.find((s) => s.id === stopId);
        return {
          vehicleNo: String(first(b, ['CARNO', 'BUS_ID'])),
          ord: seq || stop?.ord || 0,
          stopId,
          lat: stop?.lat,
          lng: stop?.lng,
          lowFloor: String(first(b, ['LOW_BUS']) ?? '') === '1',
        };
      });
    },
  };
  return provider;
}
