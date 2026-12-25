import { gpsStop, type Stop } from './stopProgress';
import type { LatLng } from './types';

/** Stops to have come before the own bus can be told by its place. */
export const OWN_BUS_FROM = 2;

/**
 * The user's own bus, by its place on the route: the only one about as many stops along as the user is.
 * A bus position is up to a minute old, so it may be a little behind but never ahead. Null when another is close by.
 */
export function ownBus(buses: BusOnLeg[], user: { reached: number; stopped: boolean }): BusOnLeg | null {
  // Just after boarding the own bus may still be reported at the stop, and the only one listed is the one before.
  if (user.reached < OWN_BUS_FROM) return null;
  const from = (b: BusOnLeg) => b.at - user.reached;
  const near = buses.filter((b) => from(b) >= -4 && from(b) <= 3);
  return near.length === 1 && from(near[0]!) >= -2 && from(near[0]!) <= 0 ? near[0]! : null;
}

export interface BusOnLeg { vehId: string; plate: string; at: number; stopped: boolean; lowFloor?: boolean }

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN);

/**
 * Buses that have left the boarding stop and not reached the alighting one: by place along the ride,
 * and by the route's stop order so that buses going the other way past the same spot are left out.
 */
export function busesOnLeg(rows: Row[], stops: Stop[], boardOrder: number, now: number, shape?: LatLng[][]): BusOnLeg[] {
  return rows.flatMap((r) => {
    const order = num(r.sectOrd);
    // The by-route answer gives WGS84 as gpsX / gpsY (the by-vehicle one uses tmX / tmY).
    const position: [number, number] = [num(r.gpsY), num(r.gpsX)];
    const vehId = String(r.vehId ?? '');
    // One stop of slack: the order counts road sections, which may start one before or after.
    if (!(order >= boardOrder - 1 && order <= boardOrder + stops.length - 1) || !position.every(Number.isFinite) || !/^\d{5,12}$/.test(vehId)) return [];
    const hit = gpsStop(stops, { position, accuracy: 30, timestamp: now }, now, -1, undefined, shape);
    return hit && hit.reached < stops.length - 1 ? [{ vehId, plate: String(r.plainNo ?? ''), at: hit.reached, stopped: hit.stopped, ...(String(r.busType) === '1' ? { lowFloor: true } : {}) }] : [];
  });
}
