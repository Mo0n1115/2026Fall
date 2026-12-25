import { isTransit, type Place, type Route } from './types';

/** How many alternatives of each part are combined, and how many whole routes are kept. */
const PER_PART = 4;
const KEEP = 6;
export const MAX_VIAS = 2;

/**
 * Whole routes from one search per part (origin → via → … → destination). Keeps the quickest
 * combinations, and always the one with the fewest rides and the one with the least walking.
 */
export function joinRoutes(parts: Route[][], vias: Place[]): Route[] {
  let joined: Route[] = parts[0]?.slice(0, PER_PART) ?? [];
  for (const part of parts.slice(1))
    joined = joined.flatMap((a) =>
      part.slice(0, PER_PART).map((b) => {
        const legs = [...a.legs, ...b.legs];
        return {
          ...a,
          id: `${a.id}+${b.id}`,
          legs,
          duration: a.duration + b.duration,
          transfers: Math.max(0, legs.filter(isTransit).length - 1),
          walkDistance: a.walkDistance + b.walkDistance,
        };
      }),
    );
  const stays = vias.reduce((sum, v) => sum + (v.stay ?? 0), 0);
  joined = joined.map((r) => ({ ...r, duration: r.duration + stays }));
  joined.sort((a, b) => a.duration - b.duration);
  const least = (value: (r: Route) => number) => joined.reduce<Route | undefined>((m, r) => (!m || value(r) < value(m) ? r : m), undefined);
  const keep = new Set([least((r) => r.transfers), least((r) => r.walkDistance)].filter((r): r is Route => !!r));
  for (const r of joined) if (keep.size < KEEP) keep.add(r);
  return joined.filter((r) => keep.has(r)).map((r) => (vias.length ? { ...r, vias } : r));
}
