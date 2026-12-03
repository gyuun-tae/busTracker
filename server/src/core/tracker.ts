/**
 * Tracker: turns consecutive position snapshots into measured segment times and finished trips.
 *
 * The feed only tells us "bus X is at (has last passed) stop #ord". When ord advances between two polls,
 * the bus reached the new stop somewhere in between; we take the midpoint. If it skipped k stops in one
 * poll interval, the elapsed time is split over the k segments in proportion to their length.
 */
import { TUNING } from '../config';
import type { FeedBus, FinishedTrip, RouteState, Seg, TripFeatures, VehicleState } from './types';

export interface TrackerInput {
  prev: RouteState;
  feed: FeedBus[];
  now: number;
  /** segDist[ord] = metres from stop ord to ord+1 (1-based; index 0 unused) */
  segDist: number[];
  stopsCount: number;
  /** model features for a trip starting at ts */
  featuresAt: (state: RouteState, vehicleNo: string, ts: number) => TripFeatures;
}

export interface TrackerOutput {
  state: RouteState;
  newSegs: Seg[];
  finished: FinishedTrip[];
}

function splitDuration(totalSec: number, fromOrd: number, k: number, segDist: number[]): number[] {
  const d = Array.from({ length: k }, (_, i) => Math.max(segDist[fromOrd + i] ?? 0, 1));
  const sum = d.reduce((a, b) => a + b, 0);
  return d.map((x) => (totalSec * x) / sum);
}

function finish(v: VehicleState, vehicleNo: string, endTs: number): FinishedTrip | null {
  if (v.segs.length < TUNING.minTripSegs || v.tripStart == null || !v.feats) return null;
  return { vehicleNo, startTs: v.tripStart, endTs, startOrd: v.startOrd, segs: v.segs, feats: v.feats };
}

export function advanceRouteState(input: TrackerInput): TrackerOutput {
  const { prev, feed, now, segDist, featuresAt } = input;
  const state: RouteState = {
    ...prev,
    vehicles: { ...prev.vehicles },
    recent: prev.recent.filter((s) => now - s[2] <= TUNING.recentWindowMs),
    lastTrips: [...prev.lastTrips],
    vehicleLast: { ...prev.vehicleLast },
  };
  const newSegs: Seg[] = [];
  const finished: FinishedTrip[] = [];

  // arrival estimate for anything that changed since the last poll
  const prevPoll = prev.updatedAt;
  const tArr = prevPoll != null && now - prevPoll <= 5 * 60_000 ? Math.round((prevPoll + now) / 2) : now;
  const reliableGap = prevPoll != null && now - prevPoll <= 5 * 60_000;

  const seen = new Set<string>();
  for (const bus of feed) {
    if (!bus.vehicleNo || !Number.isFinite(bus.ord)) continue;
    seen.add(bus.vehicleNo);
    const v = state.vehicles[bus.vehicleNo];
    const pos = { stopId: bus.stopId, lat: bus.lat, lng: bus.lng, lowFloor: bus.lowFloor };

    if (!v) {
      // newly appeared. Near the start of the route -> a fresh trip whose start we know.
      const freshStart = bus.ord <= 3 && reliableGap;
      state.vehicles[bus.vehicleNo] = {
        ...pos,
        ord: bus.ord,
        arrivedAt: freshStart ? tArr : null,
        lastSeen: now,
        tripStart: freshStart ? tArr : null,
        startOrd: bus.ord,
        segs: [],
        feats: freshStart ? featuresAt(state, bus.vehicleNo, tArr) : null,
      };
      continue;
    }

    const delta = bus.ord - v.ord;
    if (delta === 0 || (delta < 0 && delta >= -2)) {
      // same stop, or small backwards jitter from map-matching: keep position, refresh coordinates
      state.vehicles[bus.vehicleNo] = { ...v, ...pos, ord: v.ord, lastSeen: now };
      continue;
    }

    if (delta < 0) {
      // wrapped around: previous trip is over, a new one starts
      const f = finish(v, bus.vehicleNo, v.arrivedAt ?? v.lastSeen);
      if (f) finished.push(f);
      state.vehicles[bus.vehicleNo] = {
        ...pos,
        ord: bus.ord,
        arrivedAt: reliableGap ? tArr : null,
        lastSeen: now,
        tripStart: reliableGap ? tArr : null,
        startOrd: bus.ord,
        segs: [],
        feats: reliableGap ? featuresAt(state, bus.vehicleNo, tArr) : null,
      };
      continue;
    }

    // moved forward by `delta` stops
    const next: VehicleState = { ...v, ...pos, ord: bus.ord, lastSeen: now, segs: [...v.segs] };
    if (delta <= TUNING.maxJump && v.arrivedAt != null && reliableGap) {
      const total = (tArr - v.arrivedAt) / 1000;
      const parts = splitDuration(total, v.ord, delta, segDist);
      const ok = parts.every((p) => p >= TUNING.minSegSec && p <= TUNING.maxSegSec);
      if (ok) {
        let t = v.arrivedAt;
        parts.forEach((p, i) => {
          t += p * 1000;
          const seg: Seg = [v.ord + i, Math.round(p), Math.round(t)];
          next.segs.push(seg);
          newSegs.push(seg);
          state.recent.push(seg);
        });
      }
    }
    next.arrivedAt = reliableGap ? tArr : null;
    if (next.tripStart == null && next.arrivedAt != null) {
      next.tripStart = next.arrivedAt;
      next.startOrd = next.ord;
      next.feats = featuresAt(state, bus.vehicleNo, next.arrivedAt);
    }
    state.vehicles[bus.vehicleNo] = next;
  }

  // vehicles that left the feed
  for (const [no, v] of Object.entries(state.vehicles)) {
    if (seen.has(no)) continue;
    if (now - v.lastSeen > TUNING.vanishMs) {
      const f = finish(v, no, v.arrivedAt ?? v.lastSeen);
      if (f) finished.push(f);
      delete state.vehicles[no];
    }
  }

  state.updatedAt = now;
  return { state, newSegs, finished };
}
