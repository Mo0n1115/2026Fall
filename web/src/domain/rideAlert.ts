import { distanceM } from './geo';
import { lineName } from './line';
import { endsShort } from './trainChoice';
import { isTransit, type ArrivalSnapshot, type LatLng, type Route, type TransitLeg, type Vehicle } from './types';

/** How this browser can take a push message; anything but `ready` is explained to the user. */
export type AlertSupport =
  | 'ready'
  /** iPhone and iPad take them only from an app on the home screen. */
  | 'add-to-home'
  /** Browsers inside other apps (KakaoTalk, Naver, Instagram …) have none. */
  | 'in-app'
  | 'old-ios'
  | 'denied'
  | 'none';

export interface Browser {
  userAgent: string;
  touchPoints: number;
  /** Opened from the home screen. */
  standalone: boolean;
  /** Service worker, push and notifications are all there. */
  push: boolean;
  permission: 'default' | 'granted' | 'denied';
}

const IN_APP = /KAKAOTALK|NAVER\(|DaumApps|Instagram|FBAN|FBAV|\bLine\/|everytimeApp|; wv\)/i;

export function alertSupport(b: Browser): AlertSupport {
  // An iPad calls itself a Mac, but a Mac has no touch screen.
  const ios = /iPhone|iPad|iPod/.test(b.userAgent) || (/Macintosh/.test(b.userAgent) && b.touchPoints > 1);
  if (IN_APP.test(b.userAgent)) return 'in-app';
  if (ios && !b.standalone) return 'add-to-home';
  if (!b.push) return ios ? 'old-ios' : 'none';
  return b.permission === 'denied' ? 'denied' : 'ready';
}

/** What the server needs to follow a vehicle, see server/alerts.ts. */
export interface AlertRide {
  goal: 'BOARD' | 'ALIGHT' | 'ARRIVE';
  kind: 'SUBWAY' | 'BUS' | 'WALK';
  place: string;
  vehicle: string;
  stop: string;
  label: string;
  after: string;
  walk: number | null;
  before: string[];
}

/** Null when the ride cannot be followed to its end: a bus from or to a stop outside Seoul, or a line without its stations. */
export function alightRide(leg: TransitLeg, vehicle: string, next: Pick<AlertRide, 'after' | 'walk'> = { after: '', walk: null }, busRoute?: string): AlertRide | null {
  const ride = { goal: 'ALIGHT', vehicle, stop: leg.to.name.slice(0, 40), label: '', ...next } as const;
  if (leg.mode === 'BUS') {
    if (!leg.alightArsId || !leg.busStop?.arsId) return null;
    // Its route tells the server how many stops are left, and whether the stop is behind.
    const routes = leg.busStop.routeIds, route = busRoute ?? (routes.length === 1 ? routes[0] : undefined);
    return { ...ride, kind: 'BUS', place: leg.alightArsId, before: route && /^\d{6,12}$/.test(route) ? [route] : [] };
  }
  const names = leg.stopNames ?? [];
  return names.length < 2 ? null : { ...ride, kind: 'SUBWAY', place: lineName(leg.line), before: names.slice(-3, -1).reverse() };
}

/**
 * A ride on a vehicle that is not known: nothing to choose, and nothing to follow. With the screen off the
 * phone has no position, so the server goes by the time at which the stop before should be reached.
 */
export const timedRide = (leg: TransitLeg, walk: number | null): AlertRide => ({ goal: 'ALIGHT', kind: 'WALK', place: '', vehicle: '', stop: leg.to.name.slice(0, 40), label: '', after: '', walk, before: [] });
export const isTimed = (ride: AlertRide | null) => ride?.goal === 'ALIGHT' && ride.kind === 'WALK';
/** How long before getting off a timed message comes: a stop and a bit, as the time is only an estimate. */
export const timedLead = (leg: TransitLeg) => Math.max(60, leg.duration / Math.max(1, (leg.stopNames?.length ?? leg.stopList?.length ?? leg.stops + 1) - 1)) + 30;

/**
 * What to say on a bus, by the stops left: the phone knows where it is while the page is open, so this
 * also works for a bus that was not chosen, or that no source can follow.
 */
export const busMessage = (stop: string, left: number, after: string) =>
  left === 1
    ? { title: '1정거장 뒤 하차하세요', body: `${stop}에서 내리세요` }
    : left === 0
      ? { title: '지금 내리세요', body: after ? `${stop}에 도착합니다. ${after}` : `${stop}에 도착합니다` }
      : null;

/** What comes after getting off, in words that name no searched place: those may not be stored. */
export function afterRide(route: Route, legIndex: number): Pick<AlertRide, 'after' | 'walk'> {
  const leg = route.legs[legIndex]!, next = route.legs[legIndex + 1], then = route.legs[legIndex + 2];
  if (!next) return { after: '', walk: null };
  if (isTransit(next)) return { after: `이어서 갈아탈 곳은 ${next.line}입니다`, walk: null };
  const exit = isTransit(leg) && leg.exit ? `${leg.exit}번 출구로 나가 ` : '';
  const to = route.vias?.includes(next.to) ? '경유지' : !then ? '목적지' : isTransit(then) ? (then.mode === 'SUBWAY' ? `${then.line} 타는 곳` : `${then.from.name} 정류장`) : '다음 장소';
  return { after: `${exit}${to}까지 걸으세요 · 약 ${Math.max(1, Math.round(next.duration / 60))}분`.slice(0, 80), walk: then ? null : Math.round(next.duration) };
}

/** The walk to the destination. */
export const ARRIVE: AlertRide = { goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '', stop: '목적지', label: '', after: '', walk: null, before: [] };

const idOf = (v: Vehicle) => v.trainNo ?? v.vehId;
/** Below this the vehicle is already in sight of the screen, or cannot be caught. */
const TOO_CLOSE_MS = 150_000;

/**
 * The vehicle to say something about at the boarding stop: the one said before for as long as it is
 * listed, otherwise the first that is still more than a stop away and goes far enough.
 */
export function boardRide(leg: TransitLeg, arriving: ArrivalSnapshot | null | undefined, previous: string | null, now: number): AlertRide | null {
  const place = leg.mode === 'BUS' ? leg.busStop?.arsId : leg.from.name;
  if (!place || arriving?.source !== 'realtime') return null;
  const all = arriving.vehicles.filter((v) => idOf(v) && !(leg.mode === 'SUBWAY' && endsShort(leg, v.terminal ?? '')));
  const v = all.find((x) => idOf(x) === previous) ?? all.find((x) => x.arrivalAt - now > TOO_CLOSE_MS);
  if (!v) return null;
  const label = leg.mode === 'BUS' ? `${v.route ?? leg.line}번 버스` : `${leg.line}${v.terminal ? ` ${v.terminal.replace(/행$/, '')}행` : ''} 열차`;
  return { goal: 'BOARD', kind: leg.mode, place, vehicle: idOf(v)!, stop: leg.from.name.slice(0, 40), label: label.slice(0, 40), after: '', walk: null, before: [] };
}

/** Close enough to the stop to be told about its next vehicle. */
export const NEAR_STOP_M = 200;
export const nearStop = (leg: TransitLeg, at: { position: LatLng; accuracy: number } | null | undefined) =>
  !!at && at.accuracy <= 100 && Math.min(...[leg.from.position, leg.boardAt].filter((p): p is LatLng => !!p).map((p) => distanceM(at.position, p))) <= NEAR_STOP_M;

/** Seconds left of the ride, by the stops still to go when they are known. */
export const secondsLeft = (leg: TransitLeg, reached: number | null) => {
  // Station names are kept for subways only; buses have the list with positions.
  const all = (leg.stopNames?.length ?? leg.stopList?.length ?? 0) - 1;
  return Math.round(reached === null || all < 1 ? leg.duration : (leg.duration * Math.max(0, all - reached)) / all);
};
