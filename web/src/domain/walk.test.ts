import { describe, expect, it } from 'vitest';
import type { Leg, Route } from './types';
import { crossingPoints, inGroups, signalPoints, pathPieces, walkRequests, withWalkPaths } from './walk';

const P = (n: string, lat: number) => ({ id: n, name: n, position: [lat, 127] as const });
const walk = (a: number, b: number): Leg => ({ mode: 'WALK', from: P('a', a), to: P('b', b), duration: 60, distance: 80, path: [[a, 127], [b, 127]] });
const ride = (mode: 'SUBWAY' | 'BUS', extra: object = {}): Leg =>
  ({ mode, from: P('s', 37.51), to: P('t', 37.52), duration: 60, distance: 1, path: [], line: '', headsign: '', stops: 1, congestion: null, ...extra }) as Leg;
const route = (legs: Leg[]): Route => ({ id: 'r', legs, duration: 1, transfers: 0, walkDistance: 0, source: 'forecast' });

describe('walking geometry', () => {
  it('uses station exits and skips transfers inside a station', () => {
    const r = route([walk(37.5, 37.51), ride('SUBWAY', { boardAt: [37.511, 127] }), walk(37.52, 37.521), ride('SUBWAY', { alightAt: [37.529, 127] }), walk(37.52, 37.53)]);
    expect(walkRequests(r)).toEqual([
      { legIndex: 0, from: [37.5, 127], to: [37.511, 127] },
      { legIndex: 4, from: [37.529, 127], to: [37.53, 127] },
    ]);
  });
  it('asks for more walks than one call takes in parts', () => {
    expect(inGroups([1, 2, 3, 4, 5, 6, 7]).map((g) => g.length)).toEqual([5, 2]);
    expect(inGroups([1, 2, 3, 4, 5])).toHaveLength(1);
  });
  it('replaces only the paths it received', () => {
    const r = route([walk(37.5, 37.51), ride('BUS'), walk(37.52, 37.53)]);
    const out = withWalkPaths(r, new Map([[0, { points: [[37.5, 127], [37.505, 127.001], [37.51, 127]], crossings: [] }]]));
    expect(out.legs[0]!.path).toHaveLength(3);
    expect(out.legs[2]).toBe(r.legs[2]);
    expect(withWalkPaths(r, new Map())).toBe(r);
  });
});

describe('crosswalks', () => {
  const path: [number, number][] = [[1, 1], [1, 2], [1, 3], [1, 4]];
  it('leaves the crosswalk edge undrawn', () => {
    expect(pathPieces(path, [[[1, 2], [1, 3]]])).toEqual([[[1, 1], [1, 2]], [[1, 3], [1, 4]]]);
    expect(pathPieces(path)).toEqual([path]);
    expect(pathPieces(path, [[[1, 1], [1, 2]]])).toEqual([[[1, 2], [1, 3], [1, 4]]]);
  });
  it('gives crosswalk midpoints', () => {
    expect(crossingPoints([[[1, 2], [3, 4]]])).toEqual([[2, 3]]);
  });
});

describe('signalPoints', () => {
  const lines: [number, number][][] = [0, 1, 2, 3, 4, 5].map((n) => [[37.5 + n * 0.002, 127], [37.5 + n * 0.002, 127]]);
  it('starts at the crosswalk nearest the user, or at the first one', () => {
    expect(signalPoints(lines)[0]).toEqual([37.5, 127]);
    expect(signalPoints(lines, [37.5061, 127])[0]).toEqual([37.506, 127]);
    expect(signalPoints(lines, [37.6, 127])[0]).toEqual([37.5, 127]); // testing from elsewhere
    expect(signalPoints([], [37.5, 127])).toEqual([]);
  });
});
