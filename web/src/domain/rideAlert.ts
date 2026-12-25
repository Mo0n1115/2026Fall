import { distanceM } from './geo';
import { endsShort } from './trainChoice';
import type { ArrivalSnapshot, LatLng, TransitLeg, Vehicle } from './types';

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
  goal: 'BOARD' | 'ALIGHT';
  kind: 'SUBWAY' | 'BUS';
  place: string;
  vehicle: string;
  stop: string;
  label: string;
  before: string[];
}

/** Null when the ride cannot be followed to its end: a bus from or to a stop outside Seoul, or a line without its stations. */
export function alightRide(leg: TransitLeg, vehicle: string): AlertRide | null {
  const ride = { goal: 'ALIGHT', vehicle, stop: leg.to.name.slice(0, 40), label: '' } as const;
  if (leg.mode === 'BUS') return leg.alightArsId && leg.busStop?.arsId ? { ...ride, kind: 'BUS', place: leg.alightArsId, before: [] } : null;
  const names = leg.stopNames ?? [];
  return names.length < 2 ? null : { ...ride, kind: 'SUBWAY', place: leg.line, before: names.slice(-3, -1).reverse() };
}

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
  return { goal: 'BOARD', kind: leg.mode, place, vehicle: idOf(v)!, stop: leg.from.name.slice(0, 40), label: label.slice(0, 40), before: [] };
}

/** Close enough to the stop to be told about its next vehicle. */
export const NEAR_STOP_M = 200;
export const nearStop = (leg: TransitLeg, at: { position: LatLng; accuracy: number } | null | undefined) =>
  !!at && at.accuracy <= 100 && Math.min(...[leg.from.position, leg.boardAt].filter((p): p is LatLng => !!p).map((p) => distanceM(at.position, p))) <= NEAR_STOP_M;

/** Seconds left of the ride, by the stops still to go when they are known. */
export const secondsLeft = (leg: TransitLeg, reached: number | null) => {
  const all = (leg.stopNames?.length ?? 0) - 1;
  return Math.round(reached === null || all < 1 ? leg.duration : (leg.duration * Math.max(0, all - reached)) / all);
};
