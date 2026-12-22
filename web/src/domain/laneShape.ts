import { distanceToPathM } from './geo';
import { isTransit, type LatLng, type Route } from './types';

const NEAR_M = 250;

/**
 * Whether geometry really is this leg's ride: every known stop must lie on it. A wrong line, or the
 * long way round a loop, misses stops in between.
 */
export function matchesStops(shape: LatLng[][], stops: LatLng[]): boolean {
  return shape.length > 0 && stops.every((s) => shape.some((section) => distanceToPathM(s, section) <= NEAR_M));
}

/** Same rule as the server: one odd segment must not spoil the whole request. */
const SEGMENT = /^\d{1,7}:[12]:\d{1,4}:\d{1,4}$/;

/** Unique ODsay segments of the routes on screen, at most `max`; `first` routes are never cut off. */
export function laneSegments(routes: Route[], first: string[] = [], max = 24): string[] {
  const ordered = [...routes].sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  const all = ordered.flatMap((r) => r.legs.flatMap((l) => (isTransit(l) && l.lane && SEGMENT.test(l.lane) ? [l.lane] : [])));
  return [...new Set(all)].slice(0, max);
}

/** Routes with drawing geometry on the legs that have it; `path` (the stops) is left untouched. */
export function withShapes(routes: Route[], shapes: Map<string, LatLng[][]>): Route[] {
  if (!shapes.size) return routes;
  return routes.map((route) => ({
    ...route,
    legs: route.legs.map((leg) => {
      const shape = isTransit(leg) && leg.lane ? shapes.get(leg.lane) : undefined;
      return shape && matchesStops(shape, leg.path) ? { ...leg, shape } : leg;
    }),
  }));
}
