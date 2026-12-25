import { describe, expect, it } from 'vitest';
import { cutRoad, gpsStop, type Stop } from './stopProgress';
import type { LatLng } from './types';

// Five stops going north, about 440 m apart.
const stops: Stop[] = [0, 1, 2, 3, 4].map((n) => ({ name: `s${n}`, position: [37.5 + n * 0.004, 127] }));
const fix = (position: LatLng, accuracy = 20, age = 0) => ({ position, accuracy, timestamp: 100_000 - age });
const at = (f: ReturnType<typeof fix>, previous = -1, list = stops) => {
  const r = gpsStop(list, f, 100_000, previous);
  return r && [r.reached, r.stopped];
};

describe('gpsStop', () => {
  it('tells a stop from the stretch after it', () => {
    expect(at(fix([37.508, 127]))).toEqual([2, true]);
    expect(at(fix([37.51, 127.0005]))).toEqual([2, false]);
  });
  it('says nothing for a poor, old or distant reading', () => {
    expect(at(fix([37.508, 127], 500))).toBeNull();
    expect(at(fix([37.508, 127], 20, 60_000))).toBeNull();
    expect(at(fix([37.508, 127.01]))).toBeNull();
  });
  it('needs the previous position when the route doubles back', () => {
    const loop: Stop[] = [...stops, ...[3, 2, 1].map((n) => ({ name: `b${n}`, position: [37.5 + n * 0.004, 127.0001] as LatLng }))];
    expect(at(fix([37.506, 127]), -1, loop)).toBeNull();
    expect(at(fix([37.506, 127]), 1, loop)).toEqual([1, false]);
    expect(at(fix([37.506, 127]), 5, loop)).toEqual([6, false]);
  });
});

describe('along the real road', () => {
  // The road leaves the straight line by about 200 m between s1 and s2, and comes back along the next street after s4.
  const bend: LatLng[] = [[37.5, 127], [37.504, 127], [37.504, 127.0023], [37.508, 127.0023], [37.508, 127], [37.516, 127]];
  const place = (f: ReturnType<typeof fix>, road: LatLng[][], list = stops, previous = -1) => {
    const r = gpsStop(list, f, 100_000, previous, undefined, road);
    return r && [r.reached, r.stopped];
  };
  it('tells between which stops, however far the road bends', () => {
    expect(at(fix([37.506, 127.0023]))).toBeNull(); // unknown by the straight lines
    expect(place(fix([37.506, 127.0023]), [bend])).toEqual([1, false]);
    expect(place(fix([37.506, 127.0023]), [bend.slice(0, 3), bend.slice(2)])).toEqual([1, false]);
    expect(place(fix([37.51, 127]), [bend])).toEqual([2, false]);
    expect(place(fix([37.506, 127.0046]), [bend])).toBeNull(); // 200 m off the road too
  });
  it('cuts a road used in both directions in the order of the stops', () => {
    const list: Stop[] = [...stops, { name: 'b2', position: [37.508, 127.0001] }];
    const cut = cutRoad(list, [[[37.5, 127], [37.516, 127], [37.5, 127]]])!;
    expect(cut).toHaveLength(5);
    expect(cut[4]![0]![0]).toBeCloseTo(37.516);
    expect(cut[4]!.at(-1)![0]).toBeCloseTo(37.508);
    expect(cutRoad([...stops].reverse(), [[[37.5, 127], [37.516, 127]]])).toBeNull();
  });
});
