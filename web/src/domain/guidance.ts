import { distanceM, distanceToPathM } from './geo';
import { isTransit, type LatLng, type Leg, type Route, type TransitLeg, type Wait } from './types';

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

export type Fix = { position: LatLng; accuracy: number; timestamp?: number };

export type Match =
  | { status: 'on-route'; legIndex: number; distance: number }
  | { status: 'off-route'; distance: number }
  | { status: 'uncertain'; reason: 'accuracy' };

/** Readings worse than this cannot place the user on a specific leg. */
export const MAX_ACCURACY_M = 120;

/** Distance to a leg: to its real road or track where that is known, and to the lines between its stops. */
function legDistance(p: LatLng, leg: Leg): number {
  const shape = isTransit(leg) ? (leg.shape ?? []) : [];
  return Math.min(distanceToPathM(p, leg.path), ...shape.map((section) => distanceToPathM(p, section)));
}
/** Without the real road, the way between two stops may bend well away from the straight line. */
const legTolerance = (leg: Leg, fix: Fix) => Math.max(isTransit(leg) && !leg.shape ? 120 : 60, fix.accuracy * 1.5);

/**
 * Match a GPS fix to the route. Only legs from `fromLeg` onward are considered so GPS jitter
 * never moves guidance backwards. Low-accuracy fixes are reported as uncertain, not off-route.
 */
export function matchFix(route: Route, fix: Fix, fromLeg = 0): Match {
  if (!(fix.accuracy <= MAX_ACCURACY_M)) return { status: 'uncertain', reason: 'accuracy' };
  let best = { legIndex: -1, distance: Infinity };
  let off = Infinity;
  for (let i = fromLeg; i < route.legs.length; i++) {
    const d = legDistance(fix.position, route.legs[i]!);
    off = Math.min(off, d);
    if (d > legTolerance(route.legs[i]!, fix)) continue;
    // Ties go to the later leg: a shared transfer point means the user has moved on.
    if (d <= best.distance + 1) best = { legIndex: i, distance: d };
  }
  return best.legIndex >= 0
    ? { status: 'on-route', legIndex: best.legIndex, distance: best.distance }
    : { status: 'off-route', distance: off };
}

export interface Tracker {
  candidate: number | null;
  hits: number;
  offRoute: number;
  /** Seen at the stop while waiting there. */
  atStop?: boolean;
  /** Fixes in a row close to the stop walked to. */
  close?: number;
  /** Fixes in a row on the walk after the ride, clear of the bus road. */
  offBus?: number;
  /** Moving away from the boarding stop at a vehicle's speed: where that began, and the last look. */
  run?: { from: Look; last: Look; hops: number };
}
interface Look {
  /** Metres from the boarding stop. */
  away: number;
  at: number;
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
  /** Certain without the usual checks of `movesOn`. Said again with each fix, for a step gone back to by hand. */
  sure?: boolean;
}

/** Where a vehicle counts as being at the stop to get off at. Trains are placed by the exit, some way from the platform. */
const atAlight = (leg: Leg, fix: Fix) => distanceM(fix.position, leg.to.position) <= (leg.mode === 'SUBWAY' ? 250 : Math.max(60, fix.accuracy));

/** Looks at least this far apart in time, so that GPS noise does not count as movement. */
const LOOK_MS = 3_000;
/**
 * Riding away from the stop, told by speed alone: the page may not have been open while boarding.
 * Several looks in a row, none of them a jump: walkers are slower, and a stray position does not go on.
 */
function runAway(leg: Leg, run: Tracker['run'], fix: Fix): Tracker['run'] {
  if (fix.timestamp === undefined || fix.accuracy > 50 || legDistance(fix.position, leg) > legTolerance(leg, fix)) return undefined;
  const look = { away: distanceM(fix.position, leg.from.position), at: fix.timestamp };
  if (!run) return { from: look, last: look, hops: 0 };
  const ms = look.at - run.last.at;
  if (ms < LOOK_MS) return run;
  const speed = ((look.away - run.last.away) / ms) * 1000;
  return ms > 15_000 || speed < 2 || speed > 40 ? { from: look, last: look, hops: 0 } : { from: run.from, last: look, hops: run.hops + 1 };
}
const isRiding = (run: Tracker['run']) => !!run && run.hops >= 3 && run.last.away > 150 && (run.last.away - run.from.away) / ((run.last.at - run.from.at) / 1000) >= 5;

export function trackFix(route: Route, steps: GuideStep[], current: number, tracker: Tracker, fix: Fix): Suggestion {
  const step = steps[current];
  const here = route.legs[step?.legIndex ?? 0];
  const gettingOff = step?.kind === 'ride' && !!here && atAlight(here, fix);
  const destination = route.legs.at(-1)?.to.position;
  // At the stop to get off at, the walk comes first, however near the destination is.
  if (!gettingOff && destination && fix.accuracy <= MAX_ACCURACY_M && distanceM(fix.position, destination) <= Math.max(40, fix.accuracy))
    return { tracker: initialTracker, arrived: true };

  const currentLeg = steps[current]?.legIndex ?? 0;
  const match = matchFix(route, fix, currentLeg);
  if (match.status === 'uncertain') return { tracker };

  const onFoot = step?.kind === 'walk' || step?.kind === 'transfer';
  const boarding = step?.kind === 'board' ? here : onFoot ? route.legs[currentLeg + 1] : undefined;
  let run: Tracker['run'];
  if (boarding?.mode === 'BUS') {
    run = runAway(boarding, tracker.run, fix);
    if (isRiding(run)) return { tracker: { ...tracker, run }, advanceTo: steps.findIndex((s) => s.kind === 'ride' && s.legIndex === route.legs.indexOf(boarding)), sure: true };
  }
  // At the stop itself the way there is often still the nearest line.
  const close = onFoot && boarding?.mode === 'BUS' && fix.accuracy <= 30 && distanceM(fix.position, boarding.from.position) <= 15 ? (tracker.close ?? 0) + 1 : 0;
  if (close >= 3) return { tracker: { ...tracker, close }, advanceTo: current + 1, sure: true };
  // Got off while the page was not open: on the next walk for a while, and clear of the bus road.
  const walk = step?.kind === 'ride' && here?.mode === 'BUS' && here.shape ? route.legs[currentLeg + 1] : undefined;
  const clear = walk?.mode === 'WALK' && fix.accuracy <= 40 && legDistance(fix.position, walk) <= 30 && legDistance(fix.position, here!) > legTolerance(here!, fix);
  const offBus = clear ? (tracker.offBus ?? 0) + 1 : 0;
  if (offBus >= 8) return { tracker: { ...tracker, offBus }, advanceTo: current + 1, sure: true };
  const kept = { ...(tracker.atStop ? { atStop: true } : {}), ...(run ? { run } : {}), ...(close ? { close } : {}), ...(offBus ? { offBus } : {}) };

  if (match.status === 'off-route') {
    const next = { candidate: null, hits: 0, offRoute: tracker.offRoute + 1, ...kept };
    return { tracker: next, offRoute: next.offRoute >= CONFIRMATIONS };
  }
  const waiting = step?.kind === 'board' ? route.legs[currentLeg]! : null;
  const fromStop = waiting ? distanceM(fix.position, waiting.from.position) : 0;
  const atStop = tracker.atStop || (!!waiting && fromStop <= (waiting.mode === 'SUBWAY' ? 250 : Math.max(60, fix.accuracy)));
  // Waiting at a stop and riding from it are the same leg: only the distance tells them apart.
  // A later ride or walk may use the same road: seen at this stop, it is this vehicle.
  const onIt = !!waiting && (match.legIndex === currentLeg || (atStop && legDistance(fix.position, waiting) <= legTolerance(waiting, fix)));
  const left = onIt && fromStop > Math.max(300, fix.accuracy * 2);
  const candidate = onIt ? (left ? currentLeg : null) : match.legIndex;
  const hits = candidate !== null && tracker.candidate === candidate ? tracker.hits + 1 : 1;
  const next = { candidate, hits, offRoute: 0, ...kept, ...(atStop ? { atStop } : {}) };
  if (left && hits >= CONFIRMATIONS) return { tracker: next, advanceTo: current + 1 };
  if (!onIt && match.legIndex > currentLeg && hits >= CONFIRMATIONS) {
    // Where two rides share a stop, the later one is the nearest already.
    if (gettingOff) return { tracker: next, advanceTo: current + 1 };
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
export function movesOn(route: Route, steps: GuideStep[], current: number, { advanceTo, tracker, sure }: Suggestion, fix: Fix): boolean {
  if (sure) return true;
  if (advanceTo !== current + 1) return false;
  const step = steps[current]!;
  if (step.kind === 'board') return !!tracker.atStop;
  const leg = route.legs[step.legIndex]!;
  if (step.kind !== 'ride') {
    // Along the bus road the next leg matches long before its stop, and the crosswalks would be gone.
    const next = route.legs[steps[advanceTo]!.legIndex]!;
    return distanceM(fix.position, next.from.position) <= (next.mode === 'SUBWAY' ? 150 : Math.max(60, fix.accuracy));
  }
  return atAlight(leg, fix);
}
