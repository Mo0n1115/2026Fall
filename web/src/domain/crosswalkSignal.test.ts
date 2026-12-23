import { describe, expect, it } from 'vitest';
import { crosswalkSide, matchCrossings, confirmByLights, litCrossings } from './crosswalkSignal';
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

describe('confirmByLights', () => {
  const j = [junction(...all)];
  const m = matchCrossings([across(270)], j);
  const kept = (lights: LatLng[] | null) => confirmByLights(m, j, lights).map((x) => x.position);
  it('keeps the walking-network position when a lit crosswalk is on that arm, or without data', () => {
    expect(kept([at(270, 26)])).toEqual([m[0]!.position]);
    expect(kept(null)).toEqual([m[0]!.position]);
  });
  it('drops a match with no surveyed light on its arm', () => {
    expect(kept([])).toEqual([]);
    expect(kept([at(320, 20)])).toEqual([]);
  });
});

describe('mid-road crosswalks (real geometry at 수유시장앞)', () => {
  const j = { id: '1086', lat: 37.6306573, lng: 127.024451, signals: [{ dir: 'sw' }] };
  const line: LatLng[] = [[37.630650799947354, 127.02439681171373], [37.63062480797218, 127.02427673253742]];
  const lights: LatLng[] = [[37.63062, 127.02445], [37.6306, 127.02435], [37.63065, 127.02455]];
  it('pairs the crossing next to the signal', () => {
    const m = matchCrossings([line], [j], lights);
    expect(m.map((x) => [x.junctionId, x.dir])).toEqual([['1086', 'sw']]);
    expect(confirmByLights(m, [j], lights)).toHaveLength(1);
  });
  it('stays silent without the survey, with another arm lit, two directions or a crossing the other way', () => {
    expect(matchCrossings([line], [j])).toEqual([]);
    expect(matchCrossings([line], [j], [...lights, [37.631, 127.02445]])).toEqual([]);
    expect(matchCrossings([line], [{ ...j, signals: [{ dir: 'sw' }, { dir: 'et' }] }], lights)).toEqual([]);
    expect(matchCrossings([[[37.63066, 127.02433], [37.6306, 127.02436]]], [j], lights)).toEqual([]);
  });
  it('marks only crossings whose nearest surveyed crosswalk has a light', () => {
    expect(litCrossings([line], { lit: lights, unlit: [] })).toEqual([line]);
    expect(litCrossings([line], { lit: [[37.6309, 127.0243]], unlit: [] })).toEqual([]);
    expect(litCrossings([line], { lit: [[37.63078, 127.02433]], unlit: [[37.63064, 127.02434]] })).toEqual([]);
  });
});
