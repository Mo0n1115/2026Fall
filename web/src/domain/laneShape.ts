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

/** Unique ODsay segments of the routes on screen, at most `max`. */
export function laneSegments(routes: Route[], max = 24): string[] {
  const all = routes.flatMap((r) => r.legs.flatMap((l) => (isTransit(l) && l.lane ? [l.lane] : [])));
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
