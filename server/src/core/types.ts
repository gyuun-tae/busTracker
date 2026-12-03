import type { PunctualityLabel } from '../api-types';
import type { DayType } from './time';

/** one measured stop-to-stop segment: from `ord` to `ord + 1`, taking durSec, finished at endTs */
export type Seg = [ord: number, durSec: number, endTs: number];

/** what the provider reports for one bus right now */
export interface FeedBus {
  vehicleNo: string;
  ord: number;
  stopId: string;
  lat?: number;
  lng?: number;
  lowFloor?: boolean;
}

/** model input features, frozen at trip start so training never sees the future */
export interface TripFeatures {
  hour: number;
  day: DayType;
  vehicle: string;
  /** label of this vehicle's previous trip today (driver / bus tendency) */
  vprev: PunctualityLabel | 'none';
  /** label of the most recent trip that finished on this route in the last 90 min (current traffic) */
  trend: PunctualityLabel | 'none';
}

export interface VehicleState {
  ord: number;
  stopId: string;
  lat?: number;
  lng?: number;
  lowFloor?: boolean;
  /** when the bus reached `ord` (estimated); null = unknown (first seen mid-route) */
  arrivedAt: number | null;
  lastSeen: number;
  /** first known arrival of this trip */
  tripStart: number | null;
  startOrd: number;
  segs: Seg[];
  feats: TripFeatures | null;
}

export interface RouteState {
  v: 1;
  updatedAt: number | null;
  vehicles: Record<string, VehicleState>;
  /** live segment observations from all buses on the route (last ~40 min) */
  recent: Seg[];
  /** recently finished trips on this route (newest last) */
  lastTrips: { label: PunctualityLabel; endTs: number; vehicleNo: string }[];
  /** each vehicle's last finished trip */
  vehicleLast: Record<string, { label: PunctualityLabel; endTs: number }>;
}

export const emptyRouteState = (): RouteState => ({
  v: 1,
  updatedAt: null,
  vehicles: {},
  recent: [],
  lastTrips: [],
  vehicleLast: {},
});

/** a trip the tracker has finished (before labelling) */
export interface FinishedTrip {
  vehicleNo: string;
  startTs: number;
  endTs: number;
  startOrd: number;
  segs: Seg[];
  feats: TripFeatures;
}

/** a labelled trip, as stored in the trips table */
export interface TripRecord extends FinishedTrip {
  actualSec: number;
  baselineSec: number;
  nominalSec: number;
  deviationSec: number;
  paceRatio: number;
  label: PunctualityLabel;
  predictedLabel: PunctualityLabel | null;
}
