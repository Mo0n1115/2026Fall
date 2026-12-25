import type { Place } from './types';

export type SavedPlace = ({ q: string; id: string } | { current: true }) & { stay?: number };
export interface SavedRoute {
  id: string;
  name: string;
  places: SavedPlace[];
  preference: 'comfort' | 'fast';
}

export const toSaved = (p: Place): SavedPlace => ({
  ...(p.id === 'current' ? { current: true as const } : { q: (p.query ?? p.name).slice(0, 40), id: p.id }),
  ...(p.stay ? { stay: p.stay } : {}),
});

/** Looks the place up again; null when the search no longer returns it. */
export async function findSaved(saved: SavedPlace, search: (q: string) => Promise<Place[]>, here: () => Promise<Place | null>): Promise<Place | null> {
  const stay = saved.stay ? { stay: saved.stay } : {};
  if ('current' in saved) {
    const at = await here();
    return at && { ...at, ...stay };
  }
  const hit = (await search(saved.q)).find((p) => p.id === saved.id);
  return hit ? { ...hit, query: saved.q, ...stay } : null;
}

export const defaultName = (places: Place[]) => places.map((p) => p.query ?? p.name).join(' → ').slice(0, 40);
