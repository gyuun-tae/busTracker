import type { FeedBus } from '../core/types';

export interface ProviderRoute {
  providerRouteId: string;
  routeNo: string;
  startStop?: string;
  endStop?: string;
  firstTime?: string;
  lastTime?: string;
  intervalMin?: number;
}

export interface ProviderStop {
  id: string;
  ord: number;
  name: string;
  arsId?: string;
  lat: number;
  lng: number;
  /** 0 = outbound, 1 = inbound (if known) */
  dir?: number;
}

/** adapter for one data source (TAGO, a city's own BIS, simulator...) */
export interface TransitProvider {
  name: 'tago' | 'gjbis' | 'mock';
  /** routes whose number matches routeNo (best match first) */
  findRoutes(routeNo: string): Promise<ProviderRoute[]>;
  getStops(providerRouteId: string): Promise<ProviderStop[]>;
  getBuses(providerRouteId: string): Promise<FeedBus[]>;
  /** every route of the city in one call (for registering all routes), if the source supports it */
  listRoutes?(): Promise<ProviderRoute[]>;
  /** BIS arrival predictions at a stop for every route (what regular bus apps show), if supported */
  getStopArrivals?(stopId: string): Promise<ProviderArrival[]>;
}

export interface ProviderArrival {
  providerRouteId: string;
  routeNo: string;
  /** stops between the bus and this stop */
  stopsAway: number;
  /** BIS predicted seconds until arrival */
  etaSec: number;
}
