/**
 * Checks the data.go.kr key against the real APIs and resolves the tracked route numbers.
 * Reads DATA_GO_KR_KEY from ../.env (never prints it).
 *
 * usage: npx tsx scripts/probe-api.ts [routeNo ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import { REGIONS } from '../src/config';
import { asArray, getJson } from '../src/providers/http';
import { gjbisProvider } from '../src/providers/gjbis';
import { tagoProvider } from '../src/providers/tago';

const envFile = path.resolve(import.meta.dirname, '../../.env');
const key = /^DATA_GO_KR_KEY=(.*)$/m.exec(fs.readFileSync(envFile, 'utf8'))?.[1]?.trim();
if (!key) throw new Error('DATA_GO_KR_KEY missing in .env');

const region = REGIONS[0];
const routeNos = process.argv.slice(2).length ? process.argv.slice(2) : region.trackedRouteNos;

async function tryIt<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const r = await fn();
    console.log(`✅ ${label}`);
    return r;
  } catch (e) {
    console.log(`❌ ${label}: ${(e as Error).message}`);
    return null;
  }
}

const cities = await tryIt('TAGO getCtyCodeList', async () =>
  asArray((await getJson('https://apis.data.go.kr/1613000/BusRouteInfoInqireService/getCtyCodeList', { _type: 'json' }, key)).response.body.items.item),
);
if (cities) console.log('   광주 =', cities.filter((c: any) => String(c.cityname).includes('광주')).map((c: any) => `${c.cityname}:${c.citycode}`).join(', '));

const tago = tagoProvider(key, region.tagoCityCode!, () => {});
for (const no of routeNos) {
  const found = await tryIt(`TAGO route ${no}`, () => tago.findRoutes(no));
  for (const r of found ?? []) {
    const stops = await tryIt(`  stops of ${r.routeNo} (${r.providerRouteId})`, () => tago.getStops(r.providerRouteId));
    const buses = await tryIt(`  buses of ${r.routeNo}`, () => tago.getBuses(r.providerRouteId));
    console.log(`   ${r.routeNo}: ${r.startStop} ↔ ${r.endStop}, ${stops?.length ?? '?'} stops, ${buses?.length ?? '?'} buses now, ${r.firstTime}-${r.lastTime}, every ${r.intervalMin ?? '?'} min`);
  }
}

const bis = gjbisProvider(key, () => {});
for (const no of routeNos.slice(0, 2)) {
  const found = await tryIt(`GJ BIS lineInfo ${no}`, () => bis.findRoutes(no));
  if (found?.length) console.log('  ', found.map((r) => `${r.routeNo}(${r.providerRouteId})`).join(', '));
}
