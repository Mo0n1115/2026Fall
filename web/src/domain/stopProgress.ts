import { distanceM } from './geo';
import { MAX_ACCURACY_M, type Fix } from './guidance';
import type { LatLng } from './types';

export interface Stop { name: string; position: LatLng }

/** How far along a ride the user is: the last stop reached, and whether they are at it now. */
export interface StopPosition { reached: number; stopped: boolean; source: 'train' | 'gps' }

/** Older readings freeze the marker on a stop left long ago (tunnels). */
export const MAX_FIX_AGE_MS = 30_000;
const AT_STOP_M = 50;
/** Roads bend between stops, so allow more than the 60 m used to match the route. */
const OFF_PATH_M = 120;
const TIE_M = 30;

/** Distance in metres from p to segment ab (local flat projection). */
function toSegment(p: LatLng, a: LatLng, b: LatLng): number {
  const k = Math.cos((p[0] * Math.PI) / 180);
  const ax = (a[1] - p[1]) * k, ay = a[0] - p[0];
  const dx = (b[1] - a[1]) * k, dy = b[0] - a[0];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) * 111_195;
}

/**
 * Place a GPS reading between the stops. Returns null whenever it is unsure (poor or old reading,
 * away from the ride, or two far-apart stretches fit equally), since a wrong stop can make someone
 * get off at the wrong place. `previous` is the last index shown for this ride, or -1.
 */
export function gpsStop(stops: Stop[], fix: Fix & { timestamp: number }, now: number, previous = -1, maxAge = MAX_FIX_AGE_MS): StopPosition | null {
  if (stops.length < 2 || !(fix.accuracy <= MAX_ACCURACY_M) || now - fix.timestamp > maxAge) return null;
  const pick = <T extends { i: number }>(list: T[]): T | null => {
    const ahead = list.find((c) => c.i >= previous);
    if (previous >= 0) return ahead ?? list[0] ?? null;
    return list.length && list.at(-1)!.i - list[0]!.i <= 1 ? list[0]! : null;
  };
  const radius = Math.min(100, Math.max(AT_STOP_M, fix.accuracy));
  const near = stops.map((s, i) => ({ i, d: distanceM(fix.position, s.position) })).filter((c) => c.d <= radius);
  if (near.length) {
    const hit = pick(near);
    return hit && { reached: hit.i, stopped: true, source: 'gps' };
  }
  const segments = stops.slice(1).map((s, i) => ({ i, d: toSegment(fix.position, stops[i]!.position, s.position) }));
  const best = Math.min(...segments.map((c) => c.d));
  if (best > Math.max(OFF_PATH_M, fix.accuracy * 1.5)) return null;
  const hit = pick(segments.filter((c) => c.d <= best + TIE_M));
  return hit && { reached: hit.i, stopped: false, source: 'gps' };
}
