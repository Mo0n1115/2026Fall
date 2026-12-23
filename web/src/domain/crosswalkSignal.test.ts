import { describe, expect, it } from 'vitest';
import { crosswalkSide, matchCrossings, placeOnLights } from './crosswalkSignal';
import type { LatLng } from './types';

const C: LatLng = [37.5, 127];
/** Point `m` metres from the centre towards `deg`. */
const at = (deg: number, m: number, from: LatLng = C): LatLng => [
  from[0] + (Math.cos((deg * Math.PI) / 180) * m) / 111_320,
  from[1] + (Math.sin((deg * Math.PI) / 180) * m) / (111_320 * Math.cos((from[0] * Math.PI) / 180)),
];
/** A crosswalk 20 m from the centre on the `arm` side, lying across that arm. */
const across = (arm: number, m = 20): LatLng[] => [at(arm + 90, 8, at(arm, m)), at(arm - 90, 8, at(arm, m))];
const junction = (...dirs: string[]) => ({ id: 'j', lat: C[0], lng: C[1], signals: dirs.map((dir) => ({ dir })) });
const all = ['nt', 'et', 'st', 'wt'];
const dirOf = (line: LatLng[], j = junction(...all)) => matchCrossings([line], [j])[0]?.dir;

describe('matchCrossings', () => {
  it('puts each signal on the arm 90° anticlockwise of its direction', () => {
    expect([270, 0, 90, 180].map((arm) => dirOf(across(arm)))).toEqual(all);
  });
  it('never puts nt on the north or south arm', () => {
    expect(dirOf(across(0), junction('nt', 'st'))).toBeUndefined();
    expect(dirOf(across(180), junction('nt', 'st'))).toBeUndefined();
  });
  it('handles diagonal junctions', () => {
    expect(dirOf(across(315), junction('ne', 'se', 'sw', 'nw'))).toBe('ne');
  });
  it('rejects a line running along the arm, a mid-block point, distance and two junctions', () => {
    expect(dirOf([at(270, 12), at(270, 30)])).toBeUndefined();
    expect(dirOf([at(0, 8), at(180, 8)])).toBeUndefined();
    expect(dirOf(across(270, 70))).toBeUndefined();
    const other = { ...junction(...all), id: 'k', lat: at(270, 40)[0], lng: at(270, 40)[1] };
    expect(matchCrossings([across(270)], [junction(...all), other])).toEqual([]);
  });
  it('rejects a crossing too close to the centre (성수역: 10 m)', () => {
    expect(dirOf(across(0, 10), junction('et', 'st'))).toBeUndefined();
  });
  it('names the side the crosswalk is on', () => {
    expect(['nt', 'et', 'st', 'wt', 'ne'].map(crosswalkSide)).toEqual(['서', '북', '동', '남', '북서']);
  });
});

describe('placeOnLights', () => {
  const j = [junction(...all)];
  const m = matchCrossings([across(270)], j);
  const place = (lights: LatLng[] | null) => placeOnLights(m, j, lights).map((x) => x.position);
  it('moves to the one surveyed crosswalk on that arm', () => {
    expect(place([at(270, 26)])).toEqual([at(270, 26)]);
  });
  it('stays when two fit or the data is missing', () => {
    expect(place([at(270, 20), at(270, 30)])).toEqual([m[0]!.position]);
    expect(place(null)).toEqual([m[0]!.position]);
  });
  it('drops a match with no surveyed light on its arm', () => {
    expect(place([])).toEqual([]);
    expect(place([at(320, 20)])).toEqual([]);
  });
});
