import { distanceM, distanceToPathM } from './geo';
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
/** On the real road there are no bends to allow for, only the reading itself. */
const OFF_ROAD_M = 80;
const TIE_M = 30;

/** Metres from p to segment ab, and how far along it the nearest point is, 0 to 1 (local flat projection). */
function onSegment(p: LatLng, a: LatLng, b: LatLng): { d: number; t: number } {
  const k = Math.cos((p[0] * Math.PI) / 180);
  const ax = (a[1] - p[1]) * k, ay = a[0] - p[0];
  const dx = (b[1] - a[1]) * k, dy = b[0] - a[0];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return { d: Math.hypot(ax + t * dx, ay + t * dy) * 111_195, t };
}

/**
 * The real road cut at the stops: one piece for each stretch between two of them. Every stop goes to
 * the place on the road nearest to it that is not before the stop ahead of it, so a road that is used
 * twice is still cut in the right order. Null when the road does not pass the stops in this order.
 */
export function cutRoad(stops: Stop[], shape: LatLng[][]): LatLng[][] | null {
  // In short pieces, so that the piece a stop is on says how far along the road it is.
  const road = shape.flat().flatMap((b, i, all): LatLng[] => {
    const a = all[i - 1];
    const parts = a ? Math.ceil(distanceM(a, b) / 50) : 1;
    return Array.from({ length: parts }, (_, k): LatLng => (a ? [a[0] + ((b[0] - a[0]) * (k + 1)) / parts, a[1] + ((b[1] - a[1]) * (k + 1)) / parts] : b));
  });
  const n = road.length - 1;
  if (n < 1 || stops.length < 2) return null;
  const spots = stops.map((s) => road.slice(1).map((b, j) => onSegment(s.position, road[j]!, b)));
  // cost[j]: the best total when the stop lies on segment j; from[j]: the segment of the stop before.
  let cost = spots[0]!.map((x) => x.d);
  const back: number[][] = [];
  for (const row of spots.slice(1)) {
    const from: number[] = [];
    let best = 0;
    cost = row.map((x, j) => {
      if (cost[j]! < cost[best]!) best = j;
      from.push(best);
      return cost[best]! + x.d;
    });
    back.push(from);
  }
  let j = cost.indexOf(Math.min(...cost));
  const at = [j];
  for (const from of back.reverse()) at.unshift((j = from[j]!));
  if (spots.some((row, i) => row[at[i]!]!.d > OFF_ROAD_M)) return null;
  const point = (i: number): LatLng => {
    const { t } = spots[i]![at[i]!]!, a = road[at[i]!]!, b = road[at[i]! + 1]!;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  return stops.slice(1).map((_, i) => [point(i), ...road.slice(at[i]! + 1, at[i + 1]! + 1), point(i + 1)]);
}

/** Cut once for each road: this is asked again with every position. */
const cuts = new WeakMap<LatLng[][], { stops: Stop[]; road: LatLng[][] | null }>();
function roadOf(stops: Stop[], shape?: LatLng[][]): LatLng[][] | null {
  if (!shape) return null;
  let cut = cuts.get(shape);
  if (cut?.stops !== stops) cuts.set(shape, (cut = { stops, road: cutRoad(stops, shape) }));
  return cut.road;
}

/**
 * Place a GPS reading between the stops: along the real road (`shape`) where it is known, otherwise
 * along the straight lines between them. Returns null whenever it is unsure (poor or old reading,
 * away from the ride, or two far-apart stretches fit equally), since a wrong stop can make someone
 * get off at the wrong place. `previous` is the last index shown for this ride, or -1.
 */
export function gpsStop(stops: Stop[], fix: Fix & { timestamp: number }, now: number, previous = -1, maxAge = MAX_FIX_AGE_MS, shape?: LatLng[][]): StopPosition | null {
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
  const road = roadOf(stops, shape);
  const segments = stops.slice(1).map((s, i) => ({ i, d: distanceToPathM(fix.position, road ? road[i]! : [stops[i]!.position, s.position]) }));
  const best = Math.min(...segments.map((c) => c.d));
  if (best > Math.max(road ? OFF_ROAD_M : OFF_PATH_M, fix.accuracy * 1.5)) return null;
  const hit = pick(segments.filter((c) => c.d <= best + TIE_M));
  return hit && { reached: hit.i, stopped: false, source: 'gps' };
}
