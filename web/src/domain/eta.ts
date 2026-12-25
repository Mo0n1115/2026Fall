import { distanceM } from './geo';
import type { StepKind } from './guidance';
import { isTransit, type LatLng, type Route } from './types';

export interface Progress {
  legIndex: number;
  kind: StepKind;
  /** Stops still to go of the ride, when the position is known. */
  left: number | null;
  stops: number;
  /** The phone's position, used on walks. */
  position: LatLng | null;
  /** Seconds since this step began, used when there is no position. */
  elapsed: number;
}

/**
 * Seconds from now to the destination: what is left of the current leg (by position when known,
 * otherwise by the time spent on the step) plus every later leg, wait and stay.
 */
export function remainingSeconds(route: Route, p: Progress): { seconds: number; byPosition: boolean } {
  if (p.kind === 'arrive') return { seconds: 0, byPosition: false };
  const leg = route.legs[p.legIndex]!;
  const later = route.legs
    .slice(p.legIndex + 1)
    .reduce((sum, l) => sum + l.duration + (isTransit(l) ? (l.wait?.seconds ?? 0) : (l.to.stay ?? 0)), 0);
  const stay = isTransit(leg) ? 0 : (leg.to.stay ?? 0);
  if (p.kind === 'ride' && p.left !== null && p.stops > 1) return { seconds: (leg.duration * p.left) / (p.stops - 1) + later, byPosition: true };
  if ((p.kind === 'walk' || p.kind === 'transfer') && p.position) {
    const whole = distanceM(leg.from.position, leg.to.position);
    if (whole > 30) return { seconds: leg.duration * Math.min(1, distanceM(p.position, leg.to.position) / whole) + stay + later, byPosition: true };
  }
  const current = leg.duration + stay + (p.kind === 'board' && isTransit(leg) ? (leg.wait?.seconds ?? 0) : 0);
  return { seconds: Math.max(0, current - p.elapsed) + later, byPosition: false };
}
