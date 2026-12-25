import { stationKey } from './trainTracking';
import type { TransitLeg } from './types';

/** One row of /api/exits (서울교통공사_빠른하차정보). */
export interface ExitRow {
  station: string;
  /** 상행, 하행, 내선, 외선 */
  way: string;
  door: string;
  facility: string;
}

export const FACILITIES = ['계단', '에스컬레이터', '엘리베이터'] as const;
export interface FacilityDoors { facility: (typeof FACILITIES)[number]; doors: string[] }

/** Seoul Metro lines, which this source covers. */
export const metroLine = (leg: TransitLeg) => (leg.mode === 'SUBWAY' ? (/^(?:수도권\s*)?([1-8])호선/.exec(leg.line)?.[1] ?? null) : null);

const place = (door: string) => {
  const [car, no] = door.split('-').map(Number);
  return car! * 10 + no!;
};

/** Doors that open in front of each kind of facility where this ride ends; empty when the direction is not known. */
export function exitDoors(rows: ExitRow[], leg: TransitLeg): FacilityDoors[] {
  const ways = leg.wayCode === 1 ? ['상행', '내선'] : leg.wayCode === 2 ? ['하행', '외선'] : [];
  const here = rows.filter((r) => ways.includes(r.way) && stationKey(r.station) === stationKey(leg.to.name) && /^\d{1,2}-\d$/.test(r.door));
  return FACILITIES.flatMap((facility) => {
    const doors = [...new Set(here.filter((r) => r.facility.includes(facility)).map((r) => r.door))].sort((a, b) => place(a) - place(b));
    return doors.length ? [{ facility, doors }] : [];
  });
}
