import { describe, expect, it } from 'vitest';
import { exitDoors, metroLine } from './exitDoors';
import type { TransitLeg } from './types';

const leg = (wayCode?: number, name = '창동역') => ({ mode: 'SUBWAY', line: '4호선', wayCode, to: { name } }) as unknown as TransitLeg;
const row = (way: string, door: string, facility: string, station = '창동') => ({ station, way, door, facility });
const rows = [row('상행', '10-1', '계단'), row('상행', '3-4', '계단'), row('상행', '3-4', '계단'), row('상행', '5-2', '엘리베이터'), row('하행', '1-1', '계단'), row('상행', '2-1', '계단', '신창동'), row('상행', '', '에스컬레이터')];

describe('exitDoors', () => {
  it('keeps this station and direction, each door once, in train order', () => {
    expect(exitDoors(rows, leg(1))).toEqual([{ facility: '계단', doors: ['3-4', '10-1'] }, { facility: '엘리베이터', doors: ['5-2'] }]);
    expect(exitDoors(rows, leg(2))).toEqual([{ facility: '계단', doors: ['1-1'] }]);
  });
  it('shows nothing when the direction is not known', () => expect(exitDoors(rows, leg())).toEqual([]));
  it('asks only for the lines Seoul Metro runs', () => {
    expect(['1호선', '수도권 8호선', '9호선', '신분당선', '인천 1호선'].map((line) => metroLine({ mode: 'SUBWAY', line } as TransitLeg))).toEqual(['1', '8', null, null, null]);
  });
});
