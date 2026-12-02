import { isTransit, type Route } from './types';

/**
 * Time-weighted crowding of a route's transit legs.
 * Returns null when any transit leg lacks data: unknown crowding is never treated as quiet.
 * A walk-only route has crowding 0.
 */
export function routeCongestion(route: Route): number | null {
  const transit = route.legs.filter(isTransit);
  if (!transit.length) return 0;
  let weighted = 0;
  let total = 0;
  for (const leg of transit) {
    if (!leg.congestion) return null;
    weighted += leg.congestion.level * leg.duration;
    total += leg.duration;
  }
  return total > 0 ? weighted / total : null;
}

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
