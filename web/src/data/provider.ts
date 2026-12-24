import type { ArrivalSnapshot, DataSource, LatLng, Place, Route, SeatingSnapshot } from '../domain/types';

/**
 * Everything the UI needs from the outside world. The demo implementation fabricates data;
 * a real implementation (TMAP routing, regional bus APIs, subway statistics, …) should live
 * behind a server so that secret keys never reach the browser.
 */
export interface TransitProvider {
  readonly source: DataSource;
  readonly label: string;
  searchPlaces(query: string): Promise<Place[]>;
  findRoutes(origin: Place, destination: Place, departAt: number, vias?: Place[]): Promise<Route[]>;
  getArrivals(route: Route, legIndex: number, now: number): Promise<ArrivalSnapshot | null>;
  getSeating(route: Route, legIndex: number, now: number): Promise<SeatingSnapshot | null>;
}

export const currentLocationPlace = (position: LatLng): Place => ({ id: 'current', name: '현재 위치', position });
