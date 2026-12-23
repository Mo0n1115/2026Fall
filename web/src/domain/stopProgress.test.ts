import { describe, expect, it } from 'vitest';
import { gpsStop, type Stop } from './stopProgress';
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
