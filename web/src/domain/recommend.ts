import { isTransit, type Congestion, type Route } from './types';

export interface RouteCrowding {
  /** Time-weighted level over legs with data; null when no transit leg has data. */
  level: number | null;
  /** Some transit legs had no data and were left out of the average. */
  partial: boolean;
  /** Weakest source among the legs used: demo < statistic < realtime/forecast. */
  source: Congestion['source'] | null;
}

/**
 * Time-weighted crowding of a route's transit legs with data. Legs without data are left out
 * (and flagged) rather than counted as quiet; a route with no data at all gets null.
 * A walk-only route has crowding 0.
 */
export function routeCrowding(route: Route): RouteCrowding {
  const transit = route.legs.filter(isTransit);
  if (!transit.length) return { level: 0, partial: false, source: null };
  let weighted = 0, total = 0, missing = 0;
  let source: Congestion['source'] | null = null;
  const rank = { demo: 0, statistic: 1, forecast: 2, realtime: 2 } as const;
  for (const leg of transit) {
    if (!leg.congestion) {
      missing++;
      continue;
    }
    weighted += leg.congestion.level * leg.duration;
    total += leg.duration;
    if (!source || rank[leg.congestion.source] < rank[source]) source = leg.congestion.source;
  }
  return { level: total > 0 ? weighted / total : null, partial: missing > 0 && total > 0, source };
}

export const routeCongestion = (route: Route): number | null => routeCrowding(route).level;

export type ComfortMiss = 'no-routes' | 'no-congestion-data';

export interface Recommendation {
  fastest: Route | null;
  comfortable: Route | null;
  /** Why `comfortable` is null. */
  comfortMiss?: ComfortMiss;
  /** Candidates within the extra-time limit, comfort order. */
  ranked: Route[];
}

/**
 * 가장 빠르게: shortest total duration.
 * 편하게: within `extraMinutes` of the fastest, ordered by crowding → transfers → walking → time.
 */
export function recommend(routes: Route[], extraMinutes = 15): Recommendation {
  if (!Number.isFinite(extraMinutes) || extraMinutes < 0) throw new RangeError('extraMinutes must be ≥ 0');
  if (!routes.length) return { fastest: null, comfortable: null, comfortMiss: 'no-routes', ranked: [] };

  // A route whose first vehicle has stopped for the day is only offered when every route has.
  const running = routes.filter((r) => !r.legs.some((l) => isTransit(l) && l.wait?.ended));
  if (running.length) routes = running;
  const fastest = routes.reduce((best, r) => (r.duration < best.duration ? r : best));
  const limit = fastest.duration + extraMinutes * 60;
  const ranked = routes
    .filter((r) => r.duration <= limit)
    .map((r) => ({ r, c: routeCongestion(r) }))
    .filter((x): x is { r: Route; c: number } => x.c !== null)
    .sort(
      (a, b) =>
        a.c - b.c ||
        a.r.transfers - b.r.transfers ||
        a.r.walkDistance - b.r.walkDistance ||
        a.r.duration - b.r.duration,
    )
    .map((x) => x.r);

  const comfortable = ranked[0] ?? null;
  return comfortable
    ? { fastest, comfortable, ranked }
    : { fastest, comfortable, ranked, comfortMiss: 'no-congestion-data' };
}

export function congestionLabel(level: number | null): string {
  if (level === null) return '혼잡 정보 없음';
  if (level === 0) return '도보만';
  if (level < 1.75) return '여유';
  if (level < 2.5) return '보통';
  if (level < 3.25) return '혼잡';
  return '매우 혼잡';
}
