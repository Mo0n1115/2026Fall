import { distanceM, distanceToPathM } from './geo';
import { isTransit, type LatLng, type Route, type TransitLeg, type Wait } from './types';

export type StepKind = 'walk' | 'transfer' | 'board' | 'ride' | 'arrive';

export interface GuideStep {
  kind: StepKind;
  legIndex: number;
  title: string;
  details: string[];
}

const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))}분`;
const waitText = (w: Wait) =>
  w.ended ? '운행 종료' : `대기 약 ${minutes(w.seconds)}(${{ live: '실시간', interval: '배차간격 기준', assumed: '추정' }[w.source]})`;
const vehicle = (leg: TransitLeg) => (leg.mode === 'SUBWAY' ? '지하철' : '버스');

/** Turn a route into concrete actions: walk → board → ride/alight → transfer … → arrive. */
export function buildSteps(route: Route): GuideStep[] {
  const steps: GuideStep[] = [];
  route.legs.forEach((leg, i) => {
    if (!isTransit(leg)) {
      const prev = route.legs[i - 1];
      const next = route.legs[i + 1];
      const between = prev && next && isTransit(prev) && isTransit(next);
      const toVia = route.vias?.includes(leg.to);
      steps.push({
        kind: between ? 'transfer' : 'walk',
        legIndex: i,
        title: between
          ? `${leg.to.name}에서 환승 · ${(next as TransitLeg).line}`
          : toVia
            ? `경유지 ${leg.to.name}까지 걷기`
            : next
            ? `${leg.to.name}까지 걷기`
            : `목적지 ${leg.to.name}까지 걷기`,
        details: [`도보 ${leg.distance}m · 약 ${minutes(leg.duration)}`, ...(leg.to.stay ? [`머무는 시간 ${minutes(leg.to.stay)}`] : [])],
      });
      return;
    }
    steps.push({
      kind: 'board',
      legIndex: i,
      title: `${leg.line} 승차`,
      details: [
        leg.headsign ? `${leg.from.name} · ${leg.headsign} 방면` : leg.from.name,
        vehicle(leg),
        ...(leg.wait ? [waitText(leg.wait)] : []),
      ],
    });
    steps.push({
      kind: 'ride',
      legIndex: i,
      title: `${leg.stops}정거장 후 ${leg.to.name} 하차`,
      details: [`약 ${minutes(leg.duration)}`, ...(leg.exit ? [`${leg.exit}번 출구`] : [])],
    });
  });
  const last = route.legs.at(-1);
  if (last) steps.push({ kind: 'arrive', legIndex: route.legs.length - 1, title: `${last.to.name} 도착`, details: [] });
  return steps;
}

export type Fix = { position: LatLng; accuracy: number };

export type Match =
  | { status: 'on-route'; legIndex: number; distance: number }
  | { status: 'off-route'; distance: number }
  | { status: 'uncertain'; reason: 'accuracy' };

/** Readings worse than this cannot place the user on a specific leg. */
export const MAX_ACCURACY_M = 120;

/**
 * Match a GPS fix to the route. Only legs from `fromLeg` onward are considered so GPS jitter
 * never moves guidance backwards. Low-accuracy fixes are reported as uncertain, not off-route.
 */
export function matchFix(route: Route, fix: Fix, fromLeg = 0): Match {
  if (!(fix.accuracy <= MAX_ACCURACY_M)) return { status: 'uncertain', reason: 'accuracy' };
  let best = { legIndex: -1, distance: Infinity };
  for (let i = fromLeg; i < route.legs.length; i++) {
    const d = distanceToPathM(fix.position, route.legs[i]!.path);
    // Ties go to the later leg: a shared transfer point means the user has moved on.
    if (d <= best.distance + 1) best = { legIndex: i, distance: d };
  }
  const tolerance = Math.max(60, fix.accuracy * 1.5);
  return best.distance <= tolerance
    ? { status: 'on-route', legIndex: best.legIndex, distance: best.distance }
    : { status: 'off-route', distance: best.distance };
}

export interface Tracker {
  candidate: number | null;
  hits: number;
  offRoute: number;
  /** Seen at the stop while waiting there. */
  atStop?: boolean;
}

export const initialTracker: Tracker = { candidate: null, hits: 0, offRoute: 0 };

/** Consecutive agreeing fixes required before suggesting a step change or reporting deviation. */
export const CONFIRMATIONS = 2;

export interface Suggestion {
  tracker: Tracker;
  /** Step index the user appears to have reached, when it is ahead of the current one. */
  advanceTo?: number;
  offRoute?: boolean;
  arrived?: boolean;
}

export function trackFix(route: Route, steps: GuideStep[], current: number, tracker: Tracker, fix: Fix): Suggestion {
  const destination = route.legs.at(-1)?.to.position;
  if (destination && fix.accuracy <= MAX_ACCURACY_M && distanceM(fix.position, destination) <= Math.max(40, fix.accuracy))
    return { tracker: initialTracker, arrived: true };

  const currentLeg = steps[current]?.legIndex ?? 0;
  const match = matchFix(route, fix, currentLeg);
  if (match.status === 'uncertain') return { tracker };
  if (match.status === 'off-route') {
    const next = { candidate: null, hits: 0, offRoute: tracker.offRoute + 1 };
    return { tracker: next, offRoute: next.offRoute >= CONFIRMATIONS };
  }
  const waiting = steps[current]?.kind === 'board' ? route.legs[currentLeg]! : null;
  const fromStop = waiting ? distanceM(fix.position, waiting.from.position) : 0;
  const atStop = tracker.atStop || (!!waiting && fromStop <= (waiting.mode === 'SUBWAY' ? 250 : Math.max(60, fix.accuracy)));
  // Waiting at a stop and riding from it are the same leg: only the distance tells them apart.
  const left = waiting && match.legIndex === currentLeg && fromStop > Math.max(300, fix.accuracy * 2);
  const candidate = waiting && match.legIndex === currentLeg && !left ? null : match.legIndex;
  const hits = candidate !== null && tracker.candidate === candidate ? tracker.hits + 1 : 1;
  const next = { candidate, hits, offRoute: 0, ...(atStop ? { atStop } : {}) };
  if (left && hits >= CONFIRMATIONS) return { tracker: next, advanceTo: current + 1 };
  if (match.legIndex > currentLeg && hits >= CONFIRMATIONS) {
    const leg = route.legs[match.legIndex]!;
    // Away from the boarding point on a transit leg means the user is already riding.
    const riding = isTransit(leg) && distanceM(fix.position, leg.from.position) > Math.max(200, fix.accuracy * 2);
    const target = steps.findIndex((s) => s.legIndex === match.legIndex && (!riding || s.kind === 'ride'));
    if (target > current) return { tracker: next, advanceTo: target };
  }
  return { tracker: next };
}

/**
 * Whether to go on as suggested without asking. Only to the very next step; to a stop only when there; onto a vehicle only when the
 * user was at its stop before, not still walking there along its road; and off it only at its stop: a walk
 * often leads back along the road the bus came by. Anything else stays a suggestion.
 */
export function movesOn(route: Route, steps: GuideStep[], current: number, { advanceTo, tracker }: Suggestion, fix: Fix): boolean {
  if (advanceTo !== current + 1) return false;
  const step = steps[current]!;
  if (step.kind === 'board') return !!tracker.atStop;
  const leg = route.legs[step.legIndex]!;
  if (step.kind !== 'ride') {
    // Along the bus road the next leg matches long before its stop, and the crosswalks would be gone.
    const next = route.legs[steps[advanceTo]!.legIndex]!;
    return distanceM(fix.position, next.from.position) <= (next.mode === 'SUBWAY' ? 150 : Math.max(60, fix.accuracy));
  }
  // Trains have no position underground; it is back at an exit, some way from the platform.
  return distanceM(fix.position, leg.to.position) <= (leg.mode === 'SUBWAY' ? 250 : Math.max(60, fix.accuracy));
}
