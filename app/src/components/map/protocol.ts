import type { CongestedSegment, LiveBus, Stop } from '@/api/types';
import { congestionColor, labelColor, labelTitle } from '@/theme';

/** Messages sent from React Native / React to the map document. */
export type ToMap =
  | {
      type: 'route';
      /** identifies the route; bounds are fitted only when this changes */
      key: string;
      stops: { ord: number; name: string; lat: number; lng: number }[];
      turnOrd?: number;
      /** stop to start zoomed in on (the stop the user came from) */
      focusOrd?: number;
      dark: boolean;
    }
  | {
      type: 'live';
      buses: {
        id: string;
        lat: number;
        lng: number;
        color: string;
        predicted: boolean;
        title: string;
      }[];
      congested: { fromOrd: number; toOrd: number; color: string; ratio: number }[];
      selected: string | null;
    };

/** Messages sent from the map document back to the app. */
export type FromMap = { type: 'ready' } | { type: 'busTap'; id: string } | { type: 'mapTap' };

export interface BusMapProps {
  routeKey: string;
  stops: Stop[];
  turnOrd?: number;
  focusOrd?: number;
  buses: LiveBus[];
  congested: CongestedSegment[];
  selected: string | null;
  dark: boolean;
  onBusPress: (vehicleNo: string) => void;
  onMapPress?: () => void;
}

export function routeMessage(p: BusMapProps): ToMap {
  return {
    type: 'route',
    key: p.routeKey,
    stops: p.stops.map((s) => ({ ord: s.ord, name: s.name, lat: s.lat, lng: s.lng })),
    turnOrd: p.turnOrd,
    focusOrd: p.focusOrd,
    dark: p.dark,
  };
}

export function liveMessage(p: BusMapProps): ToMap {
  return {
    type: 'live',
    buses: p.buses.map((b) => ({
      id: b.vehicleNo,
      lat: b.lat,
      lng: b.lng,
      color: labelColor(b.punctuality),
      predicted: b.punctuality.source === 'predicted' && !!b.punctuality.label,
      title: `${b.vehicleNo} · ${labelTitle(b.punctuality)}`,
    })),
    congested: p.congested.map((c) => ({ ...c, color: congestionColor(c.ratio) })),
    selected: p.selected,
  };
}

export function parseFromMap(data: unknown): FromMap | null {
  try {
    const msg = typeof data === 'string' ? JSON.parse(data) : data;
    if (msg && typeof msg === 'object' && (msg as { source?: string }).source === 'busmap') {
      return msg as FromMap;
    }
  } catch {}
  return null;
}
