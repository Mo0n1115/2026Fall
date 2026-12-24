import { describe, expect, it } from 'vitest';
import type { Route } from './types';
import { joinRoutes } from './waypoints';

const via = { id: 'v', name: 'V', position: [37.5, 127] as const };
const route = (id: string, duration: number, walkDistance = 100) =>
  ({ id, duration, walkDistance, transfers: 0, source: 'forecast', legs: [{ mode: 'BUS' }] }) as unknown as Route;

describe('joinRoutes', () => {
  it('adds the parts together', () => {
    const [r] = joinRoutes([[route('a', 60)], [route('b', 40)]], [via]);
    expect(r).toMatchObject({ id: 'a+b', duration: 100, walkDistance: 200, transfers: 1, vias: [via] });
    expect(r!.legs).toHaveLength(2);
  });
  it('keeps a few, including the one with least walking', () => {
    const many = [route('1', 1), route('2', 2), route('3', 3), route('4', 90, 0)];
    const out = joinRoutes([many, many.map((r) => ({ ...r, id: `x${r.id}` }))], [via]);
    expect(out).toHaveLength(6);
    expect(out.some((r) => r.walkDistance === 0)).toBe(true);
  });
  it('is empty when a part has no route', () => expect(joinRoutes([[route('a', 1)], []], [via])).toEqual([]));
});
