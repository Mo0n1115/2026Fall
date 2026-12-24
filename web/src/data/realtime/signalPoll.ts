import type { SignalIntersection } from './signals';

/** When there is no countdown to follow, states are only good for 15 s, so ask every 8 s. */
export const POLL_MS = 8_000;
export const PAUSE_MS = 10 * 60_000;
/** Right after a countdown ends the source may still hold the old state: ask again shortly, a few times. */
export const QUICK_MS = 1_500;
export const QUICK_TRIES = 4;
const MIN_MS = 3_000;
/** A long countdown is checked once on the way, and never left alone for longer than this. */
const LONG_S = 30;
const MAX_WAIT_MS = 50_000;

/** Seconds left of each countdown in an answer just received. */
const lefts = (intersections: SignalIntersection[]) =>
  intersections.flatMap((i) => i.signals.flatMap((s) => (s.remaining === null || i.ageMs === null ? [] : [s.remaining - i.ageMs / 1000])));

export const hasEnded = (intersections: SignalIntersection[]) => lefts(intersections).some((s) => s < 0.5);

/**
 * The countdown is run on the page, so the next query is at the first end of one.
 * `tries` counts the quick queries already made for an ended countdown.
 */
export function nextDelay(intersections: SignalIntersection[], tries: number): number {
  const all = lefts(intersections);
  if (!all.length) return POLL_MS;
  if (hasEnded(intersections) && tries < QUICK_TRIES) return QUICK_MS;
  const running = all.filter((s) => s >= 0.5);
  if (!running.length) return POLL_MS;
  const first = Math.min(...running);
  return Math.min(MAX_WAIT_MS, Math.max(MIN_MS, (first > LONG_S ? first / 2 : first + 0.5) * 1000));
}
