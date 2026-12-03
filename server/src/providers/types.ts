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
}
