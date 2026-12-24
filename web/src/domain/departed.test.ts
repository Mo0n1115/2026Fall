import { describe, expect, it } from 'vitest';
import { busesOnLeg } from './departed';

const stops = [0, 1, 2, 3].map((i) => ({ name: `s${i}`, position: [37.5, 127 + i * 0.005] as [number, number] }));
const row = (sectOrd: number, x: number, vehId = '111111111') => ({ sectOrd: String(sectOrd), gpsX: String(x), gpsY: '37.5', vehId, plainNo: '서울70사1234' });

describe('busesOnLeg', () => {
  it('keeps buses on this part of the route going this way', () => {
    expect(busesOnLeg([row(11, 127.005)], stops, 10, 0)).toEqual([{ vehId: '111111111', plate: '서울70사1234', at: 1, stopped: true }]);
  });
  it('drops the other direction, other places and the last stop', () => {
    expect(busesOnLeg([row(50, 127.005), row(11, 127.2), row(13, 127.015)], stops, 10, 0)).toEqual([]);
  });
});
