import { describe, expect, it } from 'vitest';
import { busesOnLeg, ownBus } from './departed';

const stops = [0, 1, 2, 3].map((i) => ({ name: `s${i}`, position: [37.5, 127 + i * 0.005] as [number, number] }));
const row = (sectOrd: number, x: number, vehId = '111111111') => ({ sectOrd: String(sectOrd), gpsX: String(x), gpsY: '37.5', vehId, plainNo: '서울70사1234' });

describe('busesOnLeg', () => {
  it('keeps buses on this part of the route going this way', () => {
    expect(busesOnLeg([row(11, 127.005)], stops, 10, 0)).toEqual([{ vehId: '111111111', plate: '서울70사1234', at: 1, stopped: true }]);
  });
  it('finds a bus where the road bends away from the stops', () => {
    const road = [[[37.5, 127], [37.5, 127.005], [37.503, 127.005], [37.503, 127.01], [37.5, 127.01], [37.5, 127.015]]] as [number, number][][];
    const bus = { ...row(11, 127.0075), gpsY: '37.503' };
    expect(busesOnLeg([bus], stops, 10, 0)).toEqual([]);
    expect(busesOnLeg([bus], stops, 10, 0, road)).toMatchObject([{ at: 1, stopped: false }]);
  });
  it('drops the other direction, other places and the last stop', () => {
    expect(busesOnLeg([row(50, 127.005), row(11, 127.2), row(13, 127.015)], stops, 10, 0)).toEqual([]);
  });
});

it('ownBus is the only one about as far along as the user', () => {
  const b = (at: number, vehId = String(at)) => ({ vehId, plate: '', at, stopped: false });
  const user = { reached: 5, stopped: false };
  expect(ownBus([b(0), b(4), b(9)], user)?.vehId).toBe('4');
  expect(ownBus([b(4), b(5)], user)).toBeNull(); // two close together
  expect(ownBus([b(0), b(9)], user)).toBeNull();
  expect(ownBus([b(2), b(6)], user)).toBeNull(); // the one behind could be it, reported late
  // The one before, while the own bus is still reported at the stop.
  expect([0, 1].map((reached) => ownBus([b(reached + 1)], { reached, stopped: false }))).toEqual([null, null]);
  expect(ownBus([b(6)], user)).toBeNull();
});
