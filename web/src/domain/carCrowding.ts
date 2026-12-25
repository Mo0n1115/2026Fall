import { LINE4_MEASURED, SLOT_MS } from './line4';
import { serviceNow } from './timetable';
import { stationKey } from './trainTracking';
import type { CarLoads, TransitLeg } from './types';

/**
 * Measured load of every car of line 4 (서울교통공사_4호선 열차 칸별 혼잡도 정보), averaged per
 * segment, day type and hour; built by scripts/build_car_crowding.py. No other line has such a file.
 */
export interface CarTable {
  line: string;
  basis: string;
  /** "서울역>회현" → "weekday|8" → load of cars 1…10 in % of capacity. */
  values: Record<string, Record<string, number[]>>;
}

/** Less than this between the emptiest car and the average is no reason to walk along the platform. */
export const WORTH_WALKING = 3;
const DOORS = 4;
/** Renamed in the route provider's data, not in the file. */
const RENAMED: Record<string, string> = { 불암산: '당고개' };
const nameKey = (s: string) => RENAMED[stationKey(s)] ?? stationKey(s);

const indexes = new WeakMap<CarTable, Map<string, Record<string, number[]>>>();
function index(table: CarTable) {
  let found = indexes.get(table);
  if (!found) {
    found = new Map(Object.entries(table.values).map(([k, v]) => [k.split('>').map(nameKey).join('>'), v]));
    indexes.set(table, found);
  }
  return found;
}

export const hasCarTable = (leg: { mode: string; line?: string }) => leg.mode === 'SUBWAY' && leg.line?.replace(/\s|수도권/g, '') === '4호선';

/** Expected load of each car over the ride, boarding at `startAt`; null when under half of it is measured. */
export function carLoads(leg: TransitLeg, startAt: number, table: CarTable): CarLoads | null {
  if (!hasCarTable(leg)) return null;
  const names = (leg.stopNames ?? []).map(nameKey);
  const parts = names.length - 1;
  if (parts < 1) return null;
  const sum = new Array<number>(10).fill(0);
  let measured = 0;
  for (let i = 0; i < parts; i++) {
    const { day, minute } = serviceNow(startAt + (leg.duration * 1000 * i) / parts);
    const load = index(table).get(`${names[i]}>${names[i + 1]}`)?.[`${day === 'weekday' ? day : 'holiday'}|${Math.floor(minute / 60)}`];
    if (!load) continue;
    measured++;
    load.forEach((v, c) => (sum[c]! += v));
  }
  if (!measured || measured < parts / 2) return null;
  const cars = sum.map((v) => Math.round(v / measured));
  const average = Math.round(sum.reduce((a, b) => a + b, 0) / measured / cars.length);
  const start = serviceNow(startAt);
  return { cars, average, partial: measured < parts, boardAt: startAt, basis: `${table.basis} ${start.day === 'weekday' ? '평일' : '주말·공휴일'} ${Math.floor(start.minute / 60) % 24}시대` };
}

export interface CarChoice {
  car: number;
  /** The door of that car nearest to the quick one at the end of the ride; null when that is not known. */
  door: string | null;
  load: number;
}

/** Cars clearly less crowded than the train, best first; of equals, the one nearest to the quick door. Empty when the cars are alike. */
export function eligibleCars(loads: CarLoads, fastDoor?: string): CarChoice[] {
  const fast = fastDoor?.match(/^(\d+)-(\d+)$/);
  const [fastCar, fastNo] = fast ? [Number(fast[1]), Number(fast[2])] : [null, null];
  const far = (car: number) => (fastCar === null ? 0 : Math.abs(car - fastCar));
  const door = (car: number) => (fastCar === null ? null : `${car}-${car === fastCar ? fastNo : car < fastCar ? DOORS : 1}`);
  return loads.cars
    .map((load, i) => ({ car: i + 1, load, door: door(i + 1) }))
    .filter((c) => loads.average - c.load >= WORTH_WALKING)
    .sort((a, b) => a.load - b.load || far(a.car) - far(b.car) || a.car - b.car);
}

export interface CarClaim {
  station: string;
  way: number;
  slot: number;
  cars: number[];
  loads: number[];
}

/** What to ask the server to share out; null when there is nothing to choose from, or the platform is not known. */
export function claimFor(leg: TransitLeg, cars: CarChoice[]): CarClaim | null {
  const station = nameKey(leg.from.name);
  const boardAt = leg.carLoads?.boardAt ?? 0;
  if (cars.length < 2 || !leg.wayCode || !LINE4_MEASURED.includes(station) || !boardAt) return null;
  return { station, way: leg.wayCode, slot: Math.floor(boardAt / SLOT_MS), cars: cars.map((c) => c.car), loads: cars.map((c) => c.load) };
}

/** Only rides of the coming day are shared out. A car already given stays, however late the rider is. */
export const canClaim = (claim: CarClaim, now: number) => {
  const ahead = claim.slot - Math.floor(now / SLOT_MS);
  return ahead >= 0 && ahead <= (23 * 3600_000) / SLOT_MS;
};
