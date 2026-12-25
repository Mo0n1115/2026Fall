import type { SavedPlace, SavedRoute } from './savedRoute';
import { isTransit, type Route } from './types';

/**
 * Kept on this device only: search words and place ids, never coordinates or route results
 * (the route provider does not allow its answers to be stored).
 */
export type Recent = Pick<SavedRoute, 'places' | 'preference'>;
/** A guidance cut off by a reload or by the phone closing the tab. */
export interface Unfinished extends Recent {
  /** Fingerprint of the route, to recognise it in a new search. */
  route: string;
  step: number;
  steps: number;
  at: number;
}

const RECENT = 'teum:recent';
const UNFINISHED = 'teum:guide';
const MAX_RECENT = 5;
const UNFINISHED_FOR_MS = 3 * 3600_000;

export const placesKey = (places: SavedPlace[]) => places.map((p) => `${'current' in p ? '@' : p.id}+${p.stay ?? 0}`).join('|');
export const placesLabel = (places: SavedPlace[]) => places.map((p) => ('current' in p ? '현재 위치' : p.q)).join(' → ');

const isPlace = (p: unknown): p is SavedPlace => {
  const x = p as { q?: unknown; id?: unknown; current?: unknown; stay?: unknown } | null;
  return !!x && typeof x === 'object' && (x.current === true || (typeof x.q === 'string' && typeof x.id === 'string')) && (x.stay === undefined || typeof x.stay === 'number');
};
const isRecent = (r: unknown): r is Recent => {
  const x = r as Partial<Recent> | null;
  return !!x && Array.isArray(x.places) && x.places.length >= 2 && x.places.every(isPlace) && (x.preference === 'comfort' || x.preference === 'fast');
};

/** Newest first, the same trip only once. */
export const withRecent = (list: Recent[], next: Recent) =>
  [next, ...list.filter((r) => placesKey(r.places) !== placesKey(next.places))].slice(0, MAX_RECENT);

/** The rides of a route, hashed: enough to tell it is the same one, without keeping it. */
export function routeKey(route: Route): string {
  const text = route.legs.filter(isTransit).map((l) => `${l.mode}:${l.line}:${l.from.name}:${l.to.name}`).join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// Storage can be missing or full (private browsing); the app works the same without it.
const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* not kept */
  }
};

export const loadRecent = (): Recent[] => {
  const list = read(RECENT);
  return Array.isArray(list) ? list.filter(isRecent).slice(0, MAX_RECENT) : [];
};
export const storeRecent = (list: Recent[]) => write(RECENT, list.length ? list : null);

export function loadUnfinished(now: number): Unfinished | null {
  const u = read(UNFINISHED) as Unfinished | null;
  return isRecent(u) && typeof u.route === 'string' && Number.isInteger(u.step) && u.step >= 0 && now - u.at < UNFINISHED_FOR_MS ? u : null;
}
export const storeUnfinished = (u: Unfinished | null) => write(UNFINISHED, u);
