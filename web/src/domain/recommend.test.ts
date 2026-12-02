import { describe, expect, it } from 'vitest';
import { congestionLabel, recommend, routeCongestion, routeCrowding } from './recommend';
import { route } from './testRoutes';

describe('recommend', () => {
  const fast = route('fast', { duration: 1800, congestion: [4] });
  const calm = route('calm', { duration: 2400, congestion: [1] });
  const slowCalm = route('slow', { duration: 3000, congestion: [1] });

  it('picks the shortest route as fastest', () => {
    expect(recommend([calm, fast, slowCalm]).fastest?.id).toBe('fast');
  });

  it('picks the least crowded route within the extra-time limit', () => {
    expect(recommend([fast, calm, slowCalm], 15).comfortable?.id).toBe('calm');
    expect(recommend([fast, calm, slowCalm], 5).comfortable?.id).toBe('fast');
  });

  it('never treats missing crowding as quiet', () => {
    const unknown = route('unknown', { duration: 2000, congestion: [null] });
    const r = recommend([fast, unknown], 15);
    expect(r.comfortable?.id).toBe('fast');
    expect(recommend([unknown]).comfortMiss).toBe('no-congestion-data');
  });

  it('breaks crowding ties by transfers, then walking', () => {
    const a = route('a', { duration: 2000, transfers: 1, walk: 100, congestion: [2] });
    const b = route('b', { duration: 2100, transfers: 0, walk: 900, congestion: [2] });
    const c = route('c', { duration: 2200, transfers: 0, walk: 400, congestion: [2] });
    expect(recommend([a, b, c]).ranked.map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('handles empty input and rejects a negative limit', () => {
    expect(recommend([])).toMatchObject({ fastest: null, comfortable: null, comfortMiss: 'no-routes' });
    expect(() => recommend([fast], -1)).toThrow();
  });
});

describe('routeCongestion', () => {
  it('weights legs by duration and leaves out (and flags) legs without data', () => {
    expect(routeCongestion(route('x', { duration: 1, congestion: [1, 3] }))).toBe(2);
    expect(routeCrowding(route('y', { duration: 1, congestion: [3, null] }))).toEqual({ level: 3, partial: true, source: 'demo' });
    expect(routeCrowding(route('z', { duration: 1, congestion: [null, null] })).level).toBeNull();
  });
  it('labels levels', () => {
    expect(congestionLabel(null)).toBe('혼잡 정보 없음');
    expect(congestionLabel(1)).toBe('여유');
    expect(congestionLabel(3.8)).toBe('매우 혼잡');
  });
});
