import { useEffect, useReducer, useRef } from 'react';
import type { SavedPlace } from '../domain/savedRoute';
import type { Place } from '../domain/types';

/**
 * Names of the places seen on this visit, by id. Only the words the user typed are kept between
 * visits (Kakao does not allow storing its results), and those can be nothing like the place chosen,
 * so names are looked up again to be shown and stay in memory.
 */
const names = new Map<string, string>();
const asked = new Set<string>();

export const rememberNames = (places: Place[]) => places.forEach((p) => p.id !== 'current' && names.set(p.id, p.name));

/** Looks up the names not known yet, one at a time; `search` is null while it cannot. */
export function usePlaceNames(places: SavedPlace[], search: ((q: string) => Promise<Place[]>) | null): ReadonlyMap<string, string> {
  const [, shown] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(search);
  latest.current = search;
  const missing = places.flatMap((p) => ('current' in p || names.has(p.id) ? [] : [p]));
  const key = missing.map((p) => `${p.id} ${p.q}`).join('\n');
  const ready = !!search;
  useEffect(() => {
    if (!ready || !key) return;
    let live = true;
    void (async () => {
      for (const p of missing) {
        const ask = `${p.id} ${p.q}`;
        if (!live || names.has(p.id) || asked.has(ask) || !latest.current) continue;
        asked.add(ask);
        try {
          const hit = (await latest.current(p.q)).find((x) => x.id === p.id);
          if (hit) names.set(p.id, hit.name);
        } catch {
          asked.delete(ask); // the typed words stay on show; asked again next time
        }
        shown(); // also when the list has changed meanwhile: the name may be on it still
      }
    })();
    return () => {
      live = false;
    };
    // The key stands for the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);
  return names;
}
