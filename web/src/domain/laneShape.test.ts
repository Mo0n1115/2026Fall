import { describe, expect, it } from 'vitest';
import { laneSegments, matchesStops, withShapes } from './laneShape';
import type { LatLng, Leg, Route, TransitLeg } from './types';

const stops: LatLng[] = [[37.5, 127], [37.5, 127.01], [37.5, 127.02]];
const P = (n: string) => ({ id: n, name: n, position: [37.5, 127] as LatLng });
const ride = { mode: 'SUBWAY', from: P('a'), to: P('b'), duration: 60, distance: 1, path: stops, lane: '2:2:1:3', line: '2호선', headsign: '', stops: 2, congestion: null } as unknown as Leg;
const route: Route = { id: 'r', legs: [ride], duration: 1, transfers: 0, walkDistance: 0, source: 'forecast' };
const track: LatLng[][] = [[[37.5, 127], [37.5005, 127.005], [37.5, 127.01]], [[37.5, 127.01], [37.5, 127.02]]];
const longWay: LatLng[][] = [[[37.5, 127], [37.53, 127.01], [37.5, 127.02]]];

describe('lane shapes', () => {
  it('accepts geometry that passes every stop and rejects the wrong way round', () => {
    expect(matchesStops(track, stops)).toBe(true);
    expect(matchesStops(longWay, stops)).toBe(false);
    expect(matchesStops([], stops)).toBe(false);
  });
  it('collects unique segments and leaves stops in place', () => {
    expect(laneSegments([route, route])).toEqual(['2:2:1:3']);
    const other = { ...route, id: 'o', legs: [{ ...ride, lane: '5:1:1:9' }, { ...ride, lane: 'odd' }] } as Route;
    expect(laneSegments([route, other], ['o'], 1)).toEqual(['5:1:1:9']);
    const [out] = withShapes([route], new Map([['2:2:1:3', track]]));
    expect((out!.legs[0] as TransitLeg).shape).toBe(track);
    expect(out!.legs[0]!.path).toBe(stops);
    expect((withShapes([route], new Map([['2:2:1:3', longWay]]))[0]!.legs[0] as TransitLeg).shape).toBeUndefined();
  });
});
