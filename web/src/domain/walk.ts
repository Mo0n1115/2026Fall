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

/** The route with real geometry on the walking legs that have it. */
export function withWalkPaths(route: Route, paths: Map<number, WalkPath>): Route {
  if (!paths.size) return route;
  return { ...route, legs: route.legs.map((leg, i) => (paths.has(i) ? { ...leg, path: paths.get(i)!.points } : leg)) };
}
