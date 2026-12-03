import { describe, expect, it } from 'vitest';
import { etaSec, expectedSec, makeEtaContext } from '../src/core/eta';
import { emptyModel, predict, train } from '../src/core/model';
import { featuresAt, step } from '../src/core/pipeline';
import { emptyProfile, profileAdd, profileLookup } from '../src/core/profile';
import { classify, makeBaseline, measure } from '../src/core/punctuality';
import { advanceRouteState } from '../src/core/tracker';
import { emptyRouteState, type Seg, type TripFeatures } from '../src/core/types';
import { routeNoMatchRank } from '../src/providers/http';

const T0 = Date.UTC(2026, 10, 2, 1, 0, 0); // Mon 10:00 KST
const MIN = 60_000;
const segDist = Array(50).fill(400);

describe('tracker', () => {
  it('measures segment times from ord changes and splits multi-stop jumps by distance', () => {
    let s = emptyRouteState();
    const adv = (ord: number, t: number) => {
      const out = advanceRouteState({ prev: s, feed: [{ vehicleNo: 'A', ord, stopId: `S${ord}` }], now: t, segDist, stopsCount: 40, featuresAt });
      s = out.state;
      return out;
    };
    s = advanceRouteState({ prev: s, feed: [], now: T0 - MIN, segDist, stopsCount: 40, featuresAt }).state; // collector already running
    adv(1, T0); // appears at the first stop -> fresh trip
    adv(1, T0 + MIN);
    const a = adv(2, T0 + 2 * MIN);
    expect(s.vehicles.A.tripStart).not.toBeNull();
    // arrived at 1 midway between T0-? (fresh start => T0 since no prior poll), at 2 midway (T0+1.5min)
    expect(a.newSegs.length).toBe(1);
    const b = adv(4, T0 + 4 * MIN); // jumped 2 stops
    expect(b.newSegs.map((x) => x[0])).toEqual([2, 3]);
    expect(b.newSegs[0][1]).toBe(b.newSegs[1][1]); // equal distances -> equal split
  });

  it('finishes a trip when the vehicle vanishes', () => {
    let s = emptyRouteState();
    let t = T0;
    for (let ord = 1; ord <= 8; ord++) {
      t += 2 * MIN;
      s = advanceRouteState({ prev: s, feed: [{ vehicleNo: 'A', ord, stopId: '' }], now: t, segDist, stopsCount: 40, featuresAt }).state;
    }
    const out = advanceRouteState({ prev: s, feed: [], now: t + 11 * MIN, segDist, stopsCount: 40, featuresAt });
    expect(out.finished.length).toBe(1);
    // first sighting had no previous poll -> its arrival time is unknown, so segment 1->2 is not measured
    expect(out.finished[0].segs.length).toBe(6);
    expect(out.state.vehicles.A).toBeUndefined();
  });
});

describe('punctuality', () => {
  it('uses the N stops x 2 min rule with tolerance max(60s, 15%)', () => {
    expect(classify(8 * 120, 8 * 120)).toBe('ontime');
    expect(classify(8 * 120 - 200, 8 * 120)).toBe('early'); // tol = 144s
    expect(classify(8 * 120 + 100, 8 * 120)).toBe('ontime');
    expect(classify(8 * 120 + 150, 8 * 120)).toBe('late');
  });

  it('measures over the last window of segments', () => {
    const segs: Seg[] = Array.from({ length: 10 }, (_, i) => [i + 1, i < 5 ? 300 : 80, T0 + i * MIN]);
    const m = measure(segs, makeBaseline('nominal', 120, null))!;
    expect(m.sampleSegments).toBe(8);
    expect(m.actualSec).toBe(3 * 300 + 5 * 80);
  });
});

describe('profile + eta', () => {
  it('learns usual segment times and lets live observations pull the estimate', () => {
    const p = emptyProfile();
    for (let i = 0; i < 10; i++) profileAdd(p, [[5, 100, T0 + i * MIN]]);
    expect(profileLookup(p, 5, T0)?.mean).toBeCloseTo(100, 0);
    const calm = makeEtaContext(T0 + 20 * MIN, 120, p, []);
    expect(expectedSec(calm, 5)).toBeCloseTo(100, 0);
    const jam = makeEtaContext(T0 + 20 * MIN, 120, p, [
      [5, 300, T0 + 18 * MIN],
      [5, 320, T0 + 15 * MIN],
    ]);
    expect(expectedSec(jam, 5)).toBeGreaterThan(200);
  });

  it('ETA subtracts time already spent in the current segment', () => {
    const ctx = makeEtaContext(T0, 120, null, []);
    const v = { ord: 3, stopId: '', arrivedAt: T0 - 60_000, lastSeen: T0, tripStart: T0, startOrd: 1, segs: [], feats: null };
    expect(etaSec(ctx, v, 6, null)).toBe(120 - 60 + 120 * 2);
  });
});

describe('model', () => {
  it('learns that a vehicle is consistently late and beats the majority baseline', () => {
    const m = emptyModel();
    const f = (vehicle: string): TripFeatures => ({ hour: 9, day: 'wd', vehicle, vprev: 'none', trend: 'none' });
    for (let i = 0; i < 60; i++) {
      train(m, f('SLOW'), 'late', 20);
      train(m, f(`N${i % 5}`), 'ontime', 20);
      train(m, f(`N${(i + 1) % 5}`), 'ontime', 20);
    }
    const p = predict(m, f('SLOW'), 20)!;
    expect(p.late).toBeGreaterThan(0.8);
    expect(m.eval.correct).toBeGreaterThan(m.eval.majorityCorrect);
  });
});

describe('pipeline', () => {
  it('labels, trains and profiles finished trips', () => {
    let state = emptyRouteState();
    const profile = emptyProfile();
    const model = emptyModel();
    let t = T0;
    const trips = [];
    for (let ord = 1; ord <= 12; ord++) {
      t += MIN;
      const out = step({ state, profile, model, feed: [{ vehicleNo: 'F', ord, stopId: '' }], now: t, segDist, stopsCount: 40, nominalSec: 120, baselineMode: 'nominal' });
      state = out.state;
    }
    const out = step({ state, profile, model, feed: [], now: t + 15 * MIN, segDist, stopsCount: 40, nominalSec: 120, baselineMode: 'nominal' });
    trips.push(...out.trips);
    expect(trips.length).toBe(1);
    expect(trips[0].label).toBe('early'); // 1 min per stop vs nominal 2
    expect(model.n).toBe(1);
    expect(Object.keys(profile.e).length).toBeGreaterThan(0);
  });
});

describe('route number matching', () => {
  it('handles leading zeros and old region prefixes', () => {
    expect(routeNoMatchRank('30', '30')).toBe(0);
    expect(routeNoMatchRank('07', '7')).toBe(1);
    expect(routeNoMatchRank('30', '첨단30')).toBe(2);
    expect(routeNoMatchRank('788', '마을788')).toBe(2);
    expect(routeNoMatchRank('30', '300')).toBe(-1);
    expect(routeNoMatchRank('07', '07-1')).toBe(-1);
  });
});
