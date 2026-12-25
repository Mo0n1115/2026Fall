/** [lat, lng] in WGS84. */
export type LatLng = readonly [number, number];

export interface Place {
  id: string;
  name: string;
  position: LatLng;
  /** Address or category line shown under search results. */
  address?: string;
  /** What the user typed to find it, so a saved route can look it up again. */
  query?: string;
  /** Seconds the user plans to stay, for a waypoint. */
  stay?: number;
}

/** Where a value came from. `demo` is synthetic and must never be presented as live. */
export type DataSource = 'realtime' | 'forecast' | 'statistic' | 'demo';

/** Crowding on a 1 (여유) – 4 (매우 혼잡) scale. Missing data is `null`, never "low". */
export interface Congestion {
  level: 1 | 2 | 3 | 4;
  source: DataSource;
  observedAt: number;
  /** Statistic only: average load in % of capacity (≈34% means every seat taken). */
  percent?: number;
  /** Human-readable basis, e.g. "평일 18시00분 통계". */
  basis?: string;
}

export type Mode = 'WALK' | 'SUBWAY' | 'BUS';

interface LegBase {
  mode: Mode;
  /** Seconds. */
  duration: number;
  /** Metres. */
  distance: number;
  from: Place;
  to: Place;
  /** Geometry of the leg; schematic in demo data. */
  path: LatLng[];
}

export interface WalkLeg extends LegBase {
  mode: 'WALK';
}

export interface Wait {
  seconds: number;
  source: 'live' | 'interval' | 'assumed';
  /** The boarding stop reports service over for the day. */
  ended?: boolean;
}

/** Statistical load of each car over a ride. */
export interface CarLoads {
  /** Cars 1, 2, … in % of capacity. */
  cars: number[];
  average: number;
  /** Part of the ride is not measured. */
  partial: boolean;
  /** When this ride is expected to start (epoch ms). */
  boardAt: number;
  /** e.g. "2026년 8~10월 평일 18시대" */
  basis: string;
}

export interface TransitLeg extends LegBase {
  /** Subway: what each car is usually like at that hour, where it is measured. */
  carLoads?: CarLoads | null;
  /** 간선, 지선 … of the first bus of the leg; undefined when unknown. */
  busKind?: string;
  mode: 'SUBWAY' | 'BUS';
  line: string;
  /** Direction / destination shown on the vehicle. */
  headsign: string;
  stops: number;
  congestion: Congestion | null;
  /** ODsay geometry segment of a ride ("ID:Class:StartIdx:EndIdx"). */
  lane?: string;
  /** Track / road geometry for drawing; `path` keeps the stop positions. */
  shape?: LatLng[][];
  /** Station exit coordinates for boarding / alighting, when the provider gives them. */
  boardAt?: LatLng;
  alightAt?: LatLng;
  /** Subway exit number at `to`, if known. */
  exit?: string;
  /** Boarding door for the quickest transfer/exit, e.g. "4-1", if the provider knows it. */
  fastDoor?: string;
  /** Station names from boarding to alighting, in order, when the provider lists them. */
  stopNames?: string[];
  /** Usual minutes between vehicles, from the route provider. */
  interval?: number;
  /** Expected time waiting for the vehicle; not part of `duration`. */
  wait?: Wait;
  /** Subway: ODsay direction, 1 상행(내선) / 2 하행(외선). */
  wayCode?: number;
  /** Every stop from boarding to alighting with its position (subway and bus), for the on-screen list. */
  stopList?: { name: string; position: LatLng }[];
  /** Bus only: public number of the stop to get off at, for Seoul stops. */
  alightArsId?: string;
  /** Bus only: boarding stop's public number (ARS ID, e.g. "02145") and the region's route IDs. */
  busStop?: {
    /** Set for Seoul stops only: Gyeonggi and Incheon use the same five-digit numbers for other stops. */
    arsId?: string;
    /** Set for Gyeonggi stops (2…); Incheon's (3…) are off for now. */
    regionId?: string;
    routeIds: string[];
    routeNames: string[];
    /** Number and kind by route id; Incheon's arrivals name neither. */
    lanes?: { id: string; name: string; kind?: string }[];
  };
}

export type Leg = WalkLeg | TransitLeg;

export interface Route {
  id: string;
  legs: Leg[];
  /** Seconds, including walking and waiting. */
  duration: number;
  transfers: number;
  /** Places passed through on the way, in order. */
  vias?: Place[];
  walkDistance: number;
  source: DataSource;
}

export interface Vehicle {
  id: string;
  /** Epoch ms of predicted arrival at the boarding stop; NaN when the provider gives only a message. */
  arrivalAt: number;
  /** Provider's own status text, e.g. "전역 도착", shown when there is no countdown. */
  message?: string;
  /** Train number, when known (Seoul subway), to follow the train after boarding. */
  trainNo?: string;
  /** Seoul bus id, to follow the bus after boarding. */
  vehId?: string;
  /** The bus's route in its regional system. */
  routeId?: string;
  /** Subway: direction (상행/내선…) and last station of this train. */
  updown?: string;
  terminal?: string;
  /** Route shown before the countdown when a leg can be served by several routes, e.g. "2412". */
  label?: string;
  /** Route number of the bus, also when the stop has only one. */
  route?: string;
  kind?: string;
  lowFloor?: boolean;
  /** Real crowding of this vehicle: 1 여유, 2 보통, 3 혼잡. */
  crowd?: 1 | 2 | 3;
  /** Remaining seats, when the operator reports them. */
  seats?: number;
  full?: boolean;
  last?: boolean;
}

export interface ArrivalSnapshot {
  source: DataSource;
  observedAt: number;
  validForMs: number;
  vehicles: Vehicle[];
  /** Bus: first and last departure and interval, one line per route. */
  service?: string[];
}

export interface CarOccupancy {
  car: number;
  /** Boarding door label, e.g. "3-2". Not a platform number. */
  door: string;
  generalSeats: number;
  occupiedGeneralSeats: number;
  standing: number;
}

export interface SeatingSnapshot {
  source: DataSource;
  observedAt: number;
  cars: CarOccupancy[];
}

export const isTransit = (leg: Leg): leg is TransitLeg => leg.mode !== 'WALK';
