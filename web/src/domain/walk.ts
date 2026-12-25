import { distanceM } from './geo';
import type { LatLng, Route } from './types';

export interface WalkPath {
  points: LatLng[];
  crossings: LatLng[][];
}

/** Walking legs that need street geometry: everything except transfers inside a subway station. */
export function walkRequests(route: Route): { legIndex: number; from: LatLng; to: LatLng }[] {
  return route.legs.flatMap((leg, legIndex) => {
    if (leg.mode !== 'WALK') return [];
    const prev = route.legs[legIndex - 1];
    const next = route.legs[legIndex + 1];
    if (prev?.mode === 'SUBWAY' && next?.mode === 'SUBWAY') return [];
    // Start at the station exit the rider leaves by, end at the one they enter.
    const from = (prev && prev.mode !== 'WALK' ? prev.alightAt : undefined) ?? leg.from.position;
    const to = (next && next.mode !== 'WALK' ? next.boardAt : undefined) ?? leg.to.position;
    return [{ legIndex, from, to }];
  });
}

/** The walking server takes this many walks in one call; a route with waypoints can have more. */
export const WALKS_PER_CALL = 5;
export const inGroups = <T,>(list: T[], size = WALKS_PER_CALL): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** The route with real geometry on the walking legs that have it. */
export function withWalkPaths(route: Route, paths: Map<number, WalkPath>): Route {
  if (!paths.size) return route;
  return { ...route, legs: route.legs.map((leg, i) => (paths.has(i) ? { ...leg, path: paths.get(i)!.points } : leg)) };
}

/**
 * The path without its crosswalk edges. Walking-network lines rarely sit exactly on the painted
 * crosswalk of the map, so nothing is drawn there and the map's own crosswalk shows through.
 */
export function pathPieces(path: LatLng[], crossings: LatLng[][] = []): LatLng[][] {
  const key = (p: LatLng) => `${p[0]},${p[1]}`;
  const crossed = new Set(crossings.flatMap((c) => c.slice(1).map((p, i) => `${key(c[i]!)}|${key(p)}`)));
  const pieces: LatLng[][] = [];
  let piece: LatLng[] = [];
  path.forEach((point, i) => {
    piece.push(point);
    const next = path[i + 1];
    if (!next || crossed.has(`${key(point)}|${key(next)}`)) {
      if (piece.length > 1) pieces.push(piece);
      piece = [];
    }
  });
  return pieces;
}

/** Midpoints of the first `max` crosswalks, where signals are worth looking up. */
export function crossingPoints(crossings: LatLng[][] = [], max = 3): LatLng[] {
  return crossings.slice(0, max).map((c) => {
    const a = c[0]!, b = c.at(-1)!;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  });
}

/**
 * Which crosswalk middles to ask signals for, in path order: from the one nearest the user when
 * they are on this stretch (within 150 m), otherwise from the start of it.
 */
export function signalPoints(crossings: LatLng[][] = [], gps: LatLng | null = null): LatLng[] {
  const mids = crossingPoints(crossings, crossings.length);
  let from = 0;
  if (gps) {
    const d = mids.map((m) => distanceM(gps, m));
    const best = d.indexOf(Math.min(...d));
    if (best >= 0 && d[best]! <= 150) from = best;
  }
  return mids.slice(from, from + 4);
}
