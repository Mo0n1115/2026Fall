import { useEffect, useReducer, useRef } from 'react';
import type { SavedPlace } from '../domain/savedRoute';
import type { Place } from '../domain/types';

/**
 * Names of the places seen on this visit, by id. Only the words the user typed are kept between
 * visits (Kakao does not allow storing its results), and those can be nothing like the place chosen,
 * so names are looked up again to be shown and stay in memory.
 */
const names = new Map<string, string>();
/** Places being looked up, and those whose look-up is over without a name: these show the typed words. */
const asked = new Set<string>();
const unknown = new Set<string>();
const AT_ONCE = 4;
const WAIT_MS = 5000;

export type NameSearch = ((q: string) => Promise<Place[]>) | null | undefined;
type Typed = Extract<SavedPlace, { q: string }>;
const keyOf = (p: Typed) => `${p.id} ${p.q}`;

export const rememberNames = (places: Place[]) => places.forEach((p) => p.id !== 'current' && names.set(p.id, p.name));

/**
 * What to call each place, by id: its name, or that it is being looked up. A place that is not in the
 * answer goes by the words typed. `search` is undefined until the map service is there, null when it
 * will not come.
 */
export function usePlaceNames(places: SavedPlace[], search: NameSearch): ReadonlyMap<string, string> {
  const [, shown] = useReducer((n: number) => n + 1, 0);
  const latest = useRef(search);
  latest.current = search;
  const missing = places.flatMap((p) => ('current' in p || names.has(p.id) || unknown.has(keyOf(p)) ? [] : [p]));
  const key = missing.map(keyOf).join('\n');
  const ready = !!search;
  useEffect(() => {
    if (!ready) return;
    const queue = missing.filter((p) => !asked.has(keyOf(p)));
    const work = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const { id, q } = p;
        if (asked.has(keyOf(p))) continue;
        asked.add(keyOf(p));
        const found = await Promise.race([latest.current?.(q) ?? [], new Promise<Place[]>((done) => setTimeout(done, WAIT_MS, []))]).catch(() => []);
        const hit = found.find((x) => x.id === id);
        if (hit) names.set(id, hit.name);
        else unknown.add(keyOf(p));
        shown();
      }
    };
    for (let i = 0; i < AT_ONCE; i++) void work();
    // The key stands for the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);
  if (search === null || !missing.length) return names;
  return new Map([...names, ...missing.map((p) => [p.id, '장소 확인 중…'] as const)]);
}
