/**
 * Punctuality predictor: a categorical Naive Bayes classifier, trained online (one update per finished trip).
 *
 * Predicts whether a bus will run 빠름/정시/늦음 from what is known when its trip starts:
 *   vehicle  – the bus itself (drivers tend to stay on the same bus for a shift)
 *   hour     – departure hour (rush hours, construction work windows)
 *   day      – weekday / Saturday / Sunday·holiday
 *   vprev    – how this vehicle did on its previous trip today
 *   trend    – how the latest finished trip on this route did (current traffic)
 *
 * Chosen because it learns from very few trips, updates incrementally inside a 10 ms Worker CPU budget,
 * stores as a small JSON blob, and stays explainable. Evaluation is prequential: every trip is first
 * predicted, then used for training, so accuracy is always measured on unseen data.
 */
import type { PunctualityLabel } from '../api-types';
import type { TripFeatures } from './types';

export const LABELS: PunctualityLabel[] = ['early', 'ontime', 'late'];
const FEATURES: (keyof TripFeatures)[] = ['vehicle', 'hour', 'day', 'vprev', 'trend'];

type Counts = Record<PunctualityLabel, number>;
const zero = (): Counts => ({ early: 0, ontime: 0, late: 0 });

export interface NBModel {
  v: 1;
  n: number;
  classes: Counts;
  f: Record<string, Record<string, Counts>>;
  eval: { n: number; correct: number; majorityCorrect: number; confusion: Record<string, Counts> };
}

export const emptyModel = (): NBModel => ({
  v: 1,
  n: 0,
  classes: zero(),
  f: {},
  eval: { n: 0, correct: 0, majorityCorrect: 0, confusion: { early: zero(), ontime: zero(), late: zero() } },
});

export type Probs = Record<PunctualityLabel, number>;

export function predict(m: NBModel, feats: Partial<TripFeatures>, minTrips: number, exclude: (keyof TripFeatures)[] = []): Probs | null {
  if (m.n < minTrips) return null;
  const logp: Record<PunctualityLabel, number> = zero();
  for (const c of LABELS) {
    logp[c] = Math.log((m.classes[c] + 1) / (m.n + LABELS.length));
    for (const f of FEATURES) {
      if (exclude.includes(f) || feats[f] == null) continue;
      const table = m.f[f] ?? {};
      const vocab = Object.keys(table).length + 1; // +1 for unseen values
      const cnt = table[String(feats[f])]?.[c] ?? 0;
      logp[c] += Math.log((cnt + 1) / (m.classes[c] + vocab));
    }
  }
  const max = Math.max(...LABELS.map((c) => logp[c]));
  const exp = LABELS.map((c) => Math.exp(logp[c] - max));
  const s = exp.reduce((a, b) => a + b, 0);
  const out = zero();
  LABELS.forEach((c, i) => (out[c] = Math.round((exp[i] / s) * 1000) / 1000));
  return out;
}

export const argmax = (p: Probs): PunctualityLabel => LABELS.reduce((a, b) => (p[b] > p[a] ? b : a));

/** prequential step: score the prediction made before seeing the label, then learn from it */
export function train(m: NBModel, feats: TripFeatures, label: PunctualityLabel, minTrips: number): PunctualityLabel | null {
  const p = predict(m, feats, minTrips);
  let predicted: PunctualityLabel | null = null;
  if (p) {
    predicted = argmax(p);
    const majority = LABELS.reduce((a, b) => (m.classes[b] > m.classes[a] ? b : a));
    m.eval.n += 1;
    if (predicted === label) m.eval.correct += 1;
    if (majority === label) m.eval.majorityCorrect += 1;
    m.eval.confusion[label][predicted] += 1;
  }
  m.n += 1;
  m.classes[label] += 1;
  for (const f of FEATURES) {
    const v = String(feats[f]);
    m.f[f] ??= {};
    m.f[f][v] ??= zero();
    m.f[f][v][label] += 1;
  }
  return predicted;
}
