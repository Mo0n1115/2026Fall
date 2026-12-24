import type { Place } from './types';

export type SavedPlace = { q: string; id: string } | { current: true };
export interface SavedRoute {
  id: string;
  name: string;
  places: SavedPlace[];
  preference: 'comfort' | 'fast';
}

export const toSaved = (p: Place): SavedPlace => (p.id === 'current' ? { current: true } : { q: (p.query ?? p.name).slice(0, 40), id: p.id });

/** Looks the place up again; null when the search no longer returns it. */
export async function findSaved(saved: SavedPlace, search: (q: string) => Promise<Place[]>, here: () => Promise<Place | null>): Promise<Place | null> {
  if ('current' in saved) return here();
  const hit = (await search(saved.q)).find((p) => p.id === saved.id);
  return hit ? { ...hit, query: saved.q } : null;
}

export const defaultName = (places: Place[]) => places.map((p) => p.query ?? p.name).join(' → ').slice(0, 40);
