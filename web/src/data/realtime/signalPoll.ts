import type { SignalIntersection } from './signals';

/** Data is up to ~5 s old on arrival and hidden at 15 s, so ask every 8 s. */
export const POLL_MS = 8_000;
export const PAUSE_MS = 10 * 60_000;
const MIN_MS = 3_000;

/** Wait before the next query: sooner when a countdown is about to end, never under 3 s. */
export function nextDelay(intersections: SignalIntersection[], sinceMs: number): number {
  const ends = intersections.flatMap((i) =>
    i.signals.flatMap((s) => (s.remaining === null || i.ageMs === null ? [] : [s.remaining * 1000 - i.ageMs - sinceMs + 500])),
  );
  return Math.max(MIN_MS, Math.min(POLL_MS, ...ends));
}
