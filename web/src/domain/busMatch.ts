import { busFix } from '../data/realtime/busPosition';
import { distanceM } from './geo';
import type { LatLng } from './types';

/**
 * Which bus the user is on, from their own positions and those of the route's buses. A bus position is
 * up to a minute old, so it is compared with where the user was at that moment. All of it on the phone.
 */
export interface TrackPoint { position: LatLng; accuracy: number; timestamp: number }

const KEEP_MS = 180_000;
/** Readings further apart than this say nothing about the time between them, unless the user stood still. */
const GAP_MS = 20_000;
const STILL_M = 30;
const MAX_ACCURACY_M = 50;
/** On the same bus, with both positions a little off. */
const SAME_M = 100;
/** Another bus this close could be the one as well. */
const RIVAL_M = 250;
/** Two looks count only this far apart: a bus passing the other way is near only once. */
export const APART_M = 400;

export function extendTrack(track: TrackPoint[], fix: TrackPoint): TrackPoint[] {
  const last = track.at(-1);
  if (!(fix.accuracy <= MAX_ACCURACY_M) || (last && fix.timestamp <= last.timestamp)) return track;
  return [...track.filter((p) => fix.timestamp - p.timestamp <= KEEP_MS), fix];
}

/** Where the user was at that time, or null when it is not known. */
export function whereAt(track: TrackPoint[], time: number): LatLng | null {
  const i = track.findIndex((p) => p.timestamp >= time);
  if (i < 0) return null;
  const b = track[i]!, a = track[i - 1];
  if (b.timestamp === time) return b.position;
  if (!a || (b.timestamp - a.timestamp > GAP_MS && distanceM(a.position, b.position) > STILL_M)) return null;
  const t = (time - a.timestamp) / (b.timestamp - a.timestamp);
  return [a.position[0] + (b.position[0] - a.position[0]) * t, a.position[1] + (b.position[1] - a.position[1]) * t];
}

/** One look at the buses: how far each was from the user at the time of its own position. */
export interface BusLook { user: LatLng; buses: { vehId: string; plate: string; distance: number }[] }

export function lookAtBuses(rows: Record<string, unknown>[], track: TrackPoint[]): BusLook | null {
  const user = track.at(-1)?.position;
  if (!user) return null;
  const buses = rows.flatMap((r) => {
    const vehId = String(r.vehId ?? '');
    const bus = /^\d{5,12}$/.test(vehId) ? busFix({ rows: [r] }) : null;
    const me = bus && whereAt(track, bus.timestamp);
    return bus && me ? [{ vehId, plate: String(r.plainNo ?? ''), distance: distanceM(me, bus.position) }] : [];
  });
  return { user, buses };
}

/** The one bus that stayed with the user over two looks some way apart; null while there is any doubt. */
export function busAlongside(looks: BusLook[]): { vehId: string; plate: string } | null {
  const last = looks.at(-1);
  const first = last && looks.find((l) => distanceM(l.user, last.user) >= APART_M);
  if (!first || !last) return null;
  const within = (l: BusLook, m: number) => l.buses.filter((b) => b.distance <= m);
  // Never away from the user in any look, and alone in staying near.
  const stayed = within(last, SAME_M).filter((b) => within(first, SAME_M).some((x) => x.vehId === b.vehId) && looks.every((l) => !l.buses.some((x) => x.vehId === b.vehId && x.distance > RIVAL_M)));
  const rivals = within(last, RIVAL_M).filter((b) => within(first, RIVAL_M).some((x) => x.vehId === b.vehId));
  return stayed.length === 1 && rivals.length === 1 ? { vehId: stayed[0]!.vehId, plate: stayed[0]!.plate } : null;
}
