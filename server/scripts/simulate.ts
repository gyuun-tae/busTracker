/**
 * Offline evaluation: replays N simulated days of the tracked routes through the exact production pipeline
 * (core/pipeline.ts) at 1-minute polling and measures:
 *   1. ETA error  — ours vs the "N stops × 2 min" rule vs ablations
 *   2. AI model   — prequential accuracy vs always guessing the most common label
 *   3. Bias recovery — does the per-vehicle pace we measure match the hidden pace bias in the simulator?
 *   4. Segment-time measurement error from 1-minute polling
 *
 * usage: npx tsx scripts/simulate.ts [days=14] [mode=nominal|hybrid] [out=../docs/simulation-results.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { REGIONS, TUNING, type BaselineMode } from '../src/config';
import { etaSec, makeEtaContext } from '../src/core/eta';
import { emptyModel, predict } from '../src/core/model';
import { step } from '../src/core/pipeline';
import { emptyProfile } from '../src/core/profile';
import { emptyRouteState, type TripRecord } from '../src/core/types';
import { kstHour } from '../src/core/time';
import { mockDispatches, mockFeed, mockRoute } from '../src/providers/mock';

const days = Number(process.argv[2] ?? 14);
const mode = (process.argv[3] ?? 'nominal') as BaselineMode;
const outFile = process.argv[4] ?? path.resolve(import.meta.dirname, '../../docs/simulation-results.json');

const region = REGIONS[0];
const nominalSec = region.nominalMinPerStop * 60;
// 2026-11-02 00:00 KST (Monday)
const START = Date.UTC(2026, 10, 1, 15, 0, 0);

type Err = { n: number; abs: number; sq: number; bias: number };
const newErr = (): Err => ({ n: 0, abs: 0, sq: 0, bias: 0 });
const add = (e: Err, pred: number, truth: number) => {
  const d = pred - truth;
  e.n++;
  e.abs += Math.abs(d);
  e.sq += d * d;
  e.bias += d;
};
const summary = (e: Err) => ({ n: e.n, maeSec: +(e.abs / e.n).toFixed(1), rmseSec: +Math.sqrt(e.sq / e.n).toFixed(1), biasSec: +(e.bias / e.n).toFixed(1) });

const METHODS = ['nominal_2min_per_stop', 'history_only', 'history_live', 'full_ours'] as const;
const etaAll = Object.fromEntries(METHODS.map((m) => [m, newErr()])) as Record<(typeof METHODS)[number], Err>;
const etaJam = Object.fromEntries(METHODS.map((m) => [m, newErr()])) as Record<(typeof METHODS)[number], Err>;
const etaByHorizon: Record<string, Record<string, Err>> = {};

const allTrips: (TripRecord & { routeNo: string; trueBias: number })[] = [];
const segErr = newErr();
const dailyAcc: { day: number; n: number; correct: number; majority: number }[] = [];
const models: Record<string, ReturnType<typeof emptyModel>> = {};

for (const routeNo of region.trackedRouteNos) {
  const m = mockRoute(routeNo);
  const biasOf = new Map(m.vehicles.map((v) => [v.no, v.bias]));
  let state = emptyRouteState();
  const profile = emptyProfile();
  const model = emptyModel();
  models[routeNo] = model;

  for (let day = 0; day < days; day++) {
    const dayStart = START + day * 86_400_000;
    const dispatches = mockDispatches(m, dayStart + 12 * 3600_000);
    const evalBefore = { ...model.eval };
    for (let min = 5 * 60; min < 24 * 60; min++) {
      const now = dayStart + min * 60_000;
      const feed = mockFeed(m, now);
      const out = step({ state, profile, model, feed, now, segDist: m.segDist, stopsCount: m.stops.length, nominalSec, baselineMode: mode });
      state = out.state;
      for (const t of out.trips) allTrips.push({ ...t, routeNo, trueBias: biasOf.get(t.vehicleNo) ?? 1 });

      // measurement error of freshly finished segments
      for (const t of out.trips) {
        const d = dispatches.find((x) => x.vehicleNo === t.vehicleNo && x.start <= t.startTs + 120_000 && x.arrival[x.arrival.length - 1] >= t.endTs - 120_000);
        if (!d) continue;
        for (const [ord, dur] of t.segs) add(segErr, dur, (d.arrival[ord + 1] - d.arrival[ord]) / 1000);
      }

      // ETA evaluation every 10 minutes
      if (min % 10 !== 0) continue;
      const ctx = makeEtaContext(now, nominalSec, profile, state.recent);
      for (const [no, v] of Object.entries(state.vehicles)) {
        if (v.arrivedAt == null) continue;
        const d = dispatches.find((x) => x.vehicleNo === no && x.start <= now && x.arrival[x.arrival.length - 1] > now);
        if (!d) continue;
        const probs = v.feats ? predict(model, v.feats, TUNING.modelMinTrips) : null;
        for (const h of [3, 8, 15]) {
          const target = v.ord + h;
          if (target > m.stops.length) continue;
          const truth = (d.arrival[target] - now) / 1000;
          if (truth <= 0) continue;
          const preds = {
            nominal_2min_per_stop: h * nominalSec,
            history_only: etaSec(ctx, v, target, null, { useLive: false, usePace: false }),
            history_live: etaSec(ctx, v, target, null, { useLive: true, usePace: false }),
            full_ours: etaSec(ctx, v, target, probs),
          };
          const hour = kstHour(now);
          const rush = (hour >= 7 && hour < 9) || (hour >= 17 && hour < 19);
          const crossesJam = v.ord <= m.construction[1] && target > m.construction[0];
          for (const k of METHODS) {
            add(etaAll[k], preds[k], truth);
            if (rush && crossesJam) add(etaJam[k], preds[k], truth);
            etaByHorizon[`${h}_stops`] ??= Object.fromEntries(METHODS.map((x) => [x, newErr()]));
            add(etaByHorizon[`${h}_stops`][k], preds[k], truth);
          }
        }
      }
    }
    const prev = dailyAcc[day] ?? { day: day + 1, n: 0, correct: 0, majority: 0 };
    prev.n += model.eval.n - evalBefore.n;
    prev.correct += model.eval.correct - evalBefore.correct;
    prev.majority += model.eval.majorityCorrect - evalBefore.majorityCorrect;
    dailyAcc[day] = prev;
  }
}

// --- model accuracy ---
const ev = Object.values(models).reduce(
  (a, m) => ({ n: a.n + m.eval.n, correct: a.correct + m.eval.correct, majority: a.majority + m.eval.majorityCorrect }),
  { n: 0, correct: 0, majority: 0 },
);
const confusion: Record<string, Record<string, number>> = { early: { early: 0, ontime: 0, late: 0 }, ontime: { early: 0, ontime: 0, late: 0 }, late: { early: 0, ontime: 0, late: 0 } };
for (const m of Object.values(models)) for (const a of Object.keys(confusion)) for (const p of Object.keys(confusion)) confusion[a][p] += (m.eval.confusion as any)[a][p];

// --- bias recovery ---
const byVeh = new Map<string, { bias: number; ratios: number[] }>();
for (const t of allTrips) {
  const k = t.routeNo + t.vehicleNo;
  const e = byVeh.get(k) ?? { bias: t.trueBias, ratios: [] };
  e.ratios.push(t.actualSec / (t.segs.length * nominalSec));
  byVeh.set(k, e);
}
const xs: number[] = [];
const ys: number[] = [];
for (const e of byVeh.values()) {
  xs.push(e.bias);
  ys.push(e.ratios.reduce((a, b) => a + b, 0) / e.ratios.length);
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const mx = mean(xs);
const my = mean(ys);
const corr = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0) * ys.reduce((s, y) => s + (y - my) ** 2, 0));

const labelDist = { early: 0, ontime: 0, late: 0 } as Record<string, number>;
for (const t of allTrips) labelDist[t.label]++;
const labelByBias: Record<string, Record<string, number>> = {};
for (const t of allTrips) {
  const k = String(t.trueBias);
  labelByBias[k] ??= { early: 0, ontime: 0, late: 0 };
  labelByBias[k][t.label]++;
}

const result = {
  generatedAt: new Date().toISOString(),
  setup: { days, routes: region.trackedRouteNos, baselineMode: mode, nominalMinPerStop: region.nominalMinPerStop, pollingSec: 60 },
  trips: allTrips.length,
  segmentMeasurement: summary(segErr),
  observedMinPerStop: +(allTrips.reduce((s, t) => s + t.actualSec, 0) / allTrips.reduce((s, t) => s + t.segs.length, 0) / 60).toFixed(2),
  labelDistribution: labelDist,
  labelByTrueVehicleBias: labelByBias,
  vehiclePaceVsHiddenBias: { vehicles: xs.length, pearson: +corr.toFixed(3) },
  model: {
    evaluated: ev.n,
    accuracy: +(ev.correct / ev.n).toFixed(3),
    majorityBaselineAccuracy: +(ev.majority / ev.n).toFixed(3),
    confusion_actual_x_predicted: confusion,
    byDay: dailyAcc.map((d) => ({ day: d.day, n: d.n, accuracy: d.n ? +(d.correct / d.n).toFixed(3) : null, majority: d.n ? +(d.majority / d.n).toFixed(3) : null })),
  },
  eta: {
    all: Object.fromEntries(METHODS.map((k) => [k, summary(etaAll[k])])),
    rushHourThroughConstruction: Object.fromEntries(METHODS.map((k) => [k, summary(etaJam[k])])),
    byHorizon: Object.fromEntries(Object.entries(etaByHorizon).map(([h, e]) => [h, Object.fromEntries(METHODS.map((k) => [k, summary(e[k])]))])),
  },
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, model: { ...result.model, byDay: undefined } }, null, 2));
console.log('\nwritten', outFile);
