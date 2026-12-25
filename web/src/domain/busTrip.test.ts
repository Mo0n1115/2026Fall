import { describe, expect, it } from 'vitest';
import { buildSteps, initialTracker, movesOn, trackFix } from './guidance';
import type { LatLng, Leg, Route } from './types';

/** Whole bus trips, one GPS fix a second. `null` in a track is a minute with the screen off. */
// metres east/north of a point in Seoul
const m = (x: number, y: number): LatLng => [37.5 + y / 111_195, 127 + x / (111_195 * Math.cos((37.5 * Math.PI) / 180))];
const P = (name: string, x: number, y: number) => ({ id: name, name, position: m(x, y) });
const [O, A, B, D] = [P('출발', 0, -200), P('타는 곳', 0, 0), P('내리는 곳', 2000, 0), P('도착', 1700, 250)];
const stops = [0, 500, 1000, 1500, 2000].map((x) => m(x, 0));
const legs = [
  { mode: 'WALK', from: O, to: A, distance: 200, duration: 200, path: [O.position, m(0, -5), A.position] },
  { mode: 'BUS', line: '301', headsign: '', stops: 4, duration: 600, distance: 2200, from: A, to: B, path: stops, congestion: null },
  { mode: 'WALK', from: B, to: D, distance: 600, duration: 500, path: [B.position, m(1700, 12), D.position] },
] as unknown as Leg[];
const route = { id: 'r', legs, duration: 1300, transfers: 0, walkDistance: 800, source: 'odsay' } as unknown as Route;
/** One fix a second along the points, at `speed` m/s. */
const go = (pts: [number, number][], speed: number) => { const out: [number, number][] = []; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1]!, pts[i]!]; const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / speed)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); } return out; };
const stay = (x: number, y: number, s: number) => Array.from({ length: s }, (_, i) => [x + (i % 3) - 1, y] as [number, number]);
const curved: [number, number][] = [[0, 0], [250, 90], [500, 0], [750, 90], [1000, 0], [1250, 90], [1500, 0], [1750, 90], [2000, 0]];
const bent: LatLng[][] = [curved.map(([x, y]) => m(x, y))];
const withShape = { ...route, legs: legs.map((l) => (l.mode === 'BUS' ? { ...l, shape: bent } : l)) } as Route;

type Track = ([number, number] | null)[];
function follow(r: Route, track: Track, from = 0) {
  const list = buildSteps(r);
  let step = from, t = initialTracker, clock = 0;
  const moves: { to: string; x: number; y: number }[] = [];
  let lost = 0;
  for (const point of track) {
    clock += point ? 1000 : 60_000;
    if (!point) continue;
    const fix = { position: m(...point), accuracy: 12, timestamp: clock };
    const s = trackFix(r, list, step, t, fix);
    t = s.tracker;
    if (s.offRoute) lost++;
    if (s.offRoute || s.arrived || !movesOn(r, list, step, s, fix)) continue;
    step = s.advanceTo!;
    t = initialTracker;
    moves.push({ to: list[step]!.kind, x: Math.round(point[0]), y: Math.round(point[1]) });
  }
  return { kinds: moves.map((v) => v.to), moves, lost };
}
const toStop = go([[0, -200], [0, 0]], 1.3), wait = stay(0, 0, 60), off = stay(2000, 0, 15), home = go([[2000, 0], [1700, 12], [1700, 250]], 1.3);

describe('a bus trip moves on by itself', () => {
  it('on a road that bends away from the line between the stops', () => {
    for (const r of [route, withShape]) {
      const { kinds, moves, lost } = follow(r, [...toStop, ...wait, ...go(curved, 8), ...off, ...home]);
      expect(kinds).toEqual(['board', 'ride', 'walk']);
      expect(moves[2]!.x).toBeGreaterThan(1935); // not before the stop, though the walk leads back along the road
      expect(lost).toBe(0);
    }
  });
  it('when one position in between is far off', () => {
    const ride = go(curved, 8);
    ride[5] = [40, 400];
    ride[6] = [40, 400];
    expect(follow(withShape, [...toStop, ...wait, ...ride, ...off, ...home]).kinds).toEqual(['board', 'ride', 'walk']);
  });
  it('when waiting a little before the stop', () => {
    const { moves } = follow(withShape, [...go([[0, -200], [0, -8]], 1.3), ...stay(3, -8, 60)]);
    expect(moves).toMatchObject([{ to: 'board' }]);
  });
  it('when the screen was off while boarding', () => {
    const { kinds, moves } = follow(withShape, [...go([[0, -200], [0, -90]], 1.3), null, ...go(curved.slice(2), 8), ...off, ...home]);
    expect(kinds).toEqual(['ride', 'walk']);
    expect(moves[0]!.x).toBeLessThan(700);
  });
  it('when the screen was off while getting off', () => {
    const track = [...toStop, ...wait, ...go(curved.slice(0, 5), 8), null, ...go([[1700, 170], [1700, 215]], 1.3)];
    expect(follow(withShape, track).kinds).toEqual(['board', 'ride', 'walk']);
    expect(follow(route, track).kinds).toEqual(['board', 'ride']); // road not known: it could be a bend, so it only asks
  });
  it('at a stop shared with the next bus', () => {
    const next = { ...legs[1], line: '401', from: B, to: P('종점', 2000, 1500), path: [m(2000, 0), m(2000, 700), m(2000, 1500)] };
    for (const between of [[], [{ mode: 'WALK', from: B, to: B, distance: 0, duration: 30, path: [B.position, B.position] }]]) {
      const r = { ...route, legs: [legs[0], legs[1], ...between, next] } as Route;
      const { kinds } = follow(r, [...toStop, ...wait, ...go([[0, 0], [2000, 0]], 8), ...stay(2000, 0, 60), ...go([[2000, 0], [2000, 1200]], 8)]);
      expect(kinds).toEqual(between.length ? ['board', 'ride', 'transfer', 'board', 'ride'] : ['board', 'ride', 'board', 'ride']);
    }
  });
  it('when the destination is right at the stop', () => {
    const r = { ...route, legs: [legs[0], legs[1], { mode: 'WALK', from: B, to: P('도착', 2000, 25), distance: 25, duration: 30, path: [B.position, m(2000, 25)] }] } as Route;
    expect(follow(r, [...toStop, ...wait, ...go([[0, 0], [2000, 0]], 8), ...off, ...stay(2000, 12, 5)]).kinds).toEqual(['board', 'ride', 'walk']);
  });
});

describe('a bus trip does not move on', () => {
  it('to the ride for someone walking to the stop along the bus road', () => {
    const r = { ...withShape, legs: [{ ...legs[0], from: P('출발', 600, 5), path: [m(600, 5), m(0, 5)] }, ...withShape.legs.slice(1)] } as Route;
    expect(follow(r, go([[600, 5], [0, 5]], 1.3)).kinds).toEqual(['board']);
    expect(follow(r, go([[100, 5], [600, 5]], 1.3)).kinds).toEqual([]); // the wrong way, on foot
  });
  it('to the ride for positions that jump', () => {
    const jumps = Array.from({ length: 60 }, (_, i) => (i % 20 < 10 ? [0, -90] : [420, 20]) as [number, number]);
    expect(follow(withShape, jumps).kinds).toEqual([]);
  });
  it('off the bus while it is still on the road', () => {
    const ride = go(curved, 8).filter(([x]) => x < 1900);
    expect(follow(withShape, [...toStop, ...wait, ...ride]).kinds).toEqual(['board', 'ride']);
  });
});
