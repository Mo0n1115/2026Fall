import { describe, expect, it } from 'vitest';
import { remainingSeconds } from './eta';
import type { Route } from './types';

const via = { id: 'v', name: 'v', position: [37.51, 127] as const, stay: 600 };
const start = { id: 's', name: 's', position: [37.5, 127] as const };
const route = {
  legs: [
    { mode: 'WALK', from: start, to: via, duration: 100 },
    { mode: 'BUS', from: via, to: start, duration: 300, wait: { seconds: 60 } },
  ],
} as unknown as Route;
const base = { left: null, stops: 0, position: null, elapsed: 0 };

describe('remainingSeconds', () => {
  it('adds later waits and the stay at a waypoint', () => expect(remainingSeconds(route, { ...base, legIndex: 0, kind: 'walk' }).seconds).toBe(1060));
  it('uses the stops still to go', () =>
    expect(remainingSeconds(route, { ...base, legIndex: 1, kind: 'ride', left: 2, stops: 5 })).toEqual({ seconds: 150, byPosition: true }));
  it('counts down by time without a position', () => expect(remainingSeconds(route, { ...base, legIndex: 1, kind: 'ride', elapsed: 100 }).seconds).toBe(200));
  it('uses the position on a walk', () =>
    expect(remainingSeconds(route, { ...base, legIndex: 0, kind: 'walk', position: [37.505, 127] }).seconds).toBeCloseTo(1010, -1));
});
