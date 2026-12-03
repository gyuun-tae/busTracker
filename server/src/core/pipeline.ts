/**
 * One collector step for one route, pure (no I/O): used by the Worker cron AND by the offline simulator,
 * so what we evaluate is exactly what runs in production.
 */
import type { PunctualityLabel } from '../api-types';
import { TUNING, type BaselineMode } from '../config';
import { train, type NBModel } from './model';
import { profileAdd, type Profile } from './profile';
import { makeBaseline, measure } from './punctuality';
import { dayType, kstDate, kstHour } from './time';
import { advanceRouteState } from './tracker';
import type { FeedBus, RouteState, TripFeatures, TripRecord } from './types';

export interface StepInput {
  state: RouteState;
  profile: Profile;
  model: NBModel;
  feed: FeedBus[];
  now: number;
  segDist: number[];
  stopsCount: number;
  nominalSec: number;
  baselineMode: BaselineMode;
}

export interface StepOutput {
  state: RouteState;
  trips: TripRecord[];
  profileChanged: boolean;
  modelChanged: boolean;
}

export function featuresAt(state: RouteState, vehicleNo: string, ts: number): TripFeatures {
  const today = kstDate(ts);
  const vl = state.vehicleLast[vehicleNo];
  const vprev: PunctualityLabel | 'none' = vl && kstDate(vl.endTs) === today && ts - vl.endTs < 6 * 3600_000 ? vl.label : 'none';
  const last = state.lastTrips[state.lastTrips.length - 1];
  const trend: PunctualityLabel | 'none' = last && ts - last.endTs <= 90 * 60_000 && ts >= last.endTs ? last.label : 'none';
  return { hour: kstHour(ts), day: dayType(ts), vehicle: vehicleNo, vprev, trend };
}

export function step(input: StepInput): StepOutput {
  const { profile, model, now, nominalSec } = input;
  const tracked = advanceRouteState({
    prev: input.state,
    feed: input.feed,
    now,
    segDist: input.segDist,
    stopsCount: input.stopsCount,
    featuresAt,
  });
  const state = tracked.state;
  const trips: TripRecord[] = [];

  for (const f of tracked.finished) {
    // label with the profile as it was BEFORE this trip was added (no self-reference)
    const baseline = makeBaseline(input.baselineMode, nominalSec, profile, state.recent);
    const m = measure(f.segs, baseline, null);
    if (!m) continue;
    const predictedLabel = train(model, f.feats, m.label, TUNING.modelMinTrips);
    profileAdd(profile, f.segs);
    trips.push({
      ...f,
      actualSec: m.actualSec,
      baselineSec: m.baselineSec,
      nominalSec: f.segs.length * nominalSec,
      deviationSec: m.deviationSec,
      paceRatio: m.paceRatio,
      label: m.label,
      predictedLabel,
    });
    state.lastTrips.push({ label: m.label, endTs: f.endTs, vehicleNo: f.vehicleNo });
    state.vehicleLast[f.vehicleNo] = { label: m.label, endTs: f.endTs };
  }

  // keep the state blob small
  if (state.lastTrips.length > 20) state.lastTrips = state.lastTrips.slice(-20);
  for (const [no, vl] of Object.entries(state.vehicleLast)) if (now - vl.endTs > 12 * 3600_000) delete state.vehicleLast[no];
  for (const v of Object.values(state.vehicles)) if (v.segs.length > 200) v.segs = v.segs.slice(-200);

  return { state, trips, profileChanged: trips.length > 0, modelChanged: trips.length > 0 };
}
