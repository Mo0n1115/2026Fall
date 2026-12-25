import { afterEach, expect, it, vi } from 'vitest';
import { loadRecent, loadStart, loadUnfinished, placesLabel, storeRecent, storeUnfinished, withRecent, type Recent } from './recent';

const trip = (id: string): Recent => ({ places: [{ current: true }, { q: id, id }], preference: 'comfort' });
const useStorage = () => {
  const kept = new Map<string, string>();
  for (const name of ['localStorage', 'sessionStorage'])
    vi.stubGlobal(name, { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  return kept;
};
afterEach(() => vi.unstubAllGlobals());

it('keeps the newest five trips, each once', () => {
  let list: Recent[] = [];
  for (const id of ['a', 'b', 'c', 'a', 'd', 'e', 'f']) list = withRecent(list, trip(id));
  expect(list.map((r) => placesLabel(r.places))).toEqual(['f', 'e', 'd', 'a', 'c'].map((x) => `현재 위치 → ${x}`));
});

it('shows a place by its own name once that is known', () => {
  const places = [{ current: true as const }, { q: '어어', id: 'kakao:1' }, { q: '집', id: 'kakao:2' }];
  expect(placesLabel(places, new Map([['kakao:1', '안양영어마을']]))).toBe('현재 위치 → 안양영어마을 → 집');
});

it('ignores damaged storage and works without any', () => {
  expect(loadRecent()).toEqual([]);
  const kept = useStorage();
  kept.set('teum:recent', '[{"places":[{"q":1}]},null]');
  expect(loadRecent()).toEqual([]);
  kept.set('teum:recent', '{oops');
  expect(loadRecent()).toEqual([]);
  storeRecent([trip('a')]);
  expect(loadRecent()).toEqual([trip('a')]);
});

it('offers an unfinished guidance for three hours', () => {
  useStorage();
  const u = { ...trip('a'), route: 'x', step: 2, steps: 8, at: 1000 };
  storeUnfinished(u);
  expect(loadUnfinished(2000)).toEqual(u);
  expect(loadUnfinished(1000 + 3 * 3600_000)).toBeNull();
  storeUnfinished(null);
  expect(loadUnfinished(2000)).toBeNull();
});

it('keeps where a guidance began only as long as the guidance', () => {
  const kept = useStorage();
  const u = { ...trip('a'), route: 'x', step: 2, steps: 8, at: 1000 };
  storeUnfinished(u, [37.5, 127]);
  expect(loadStart()).toEqual([37.5, 127]);
  storeUnfinished(u);
  expect(loadStart()).toBeNull();
  storeUnfinished(u, [37.5, 127]);
  expect(loadUnfinished(1000 + 3 * 3600_000)).toBeNull();
  expect(kept.size).toBe(0);
});
