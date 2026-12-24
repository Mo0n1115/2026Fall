import { describe, expect, it } from 'vitest';
import { busFix } from './busPosition';

describe('busFix', () => {
  it('reads WGS84 position and Korea time, or nothing', () => {
    expect(busFix({ rows: [{ tmX: '127.02', tmY: '37.63', dataTm: '20261224120000' }] })).toMatchObject({ position: [37.63, 127.02], timestamp: Date.parse('2026-12-24T03:00:00Z') });
    expect(busFix({ rows: [{ tmX: '200000', tmY: '500000', dataTm: '20261224120000' }] })).toBeNull();
    expect(busFix({ rows: [] })).toBeNull();
  });
});

it('reads a real answer', () => {
  const real = { vehId: '111049154', stopFlag: '1', dataTm: '20261224092536', tmX: '126.95656', tmY: '37.575642', posX: '196163.16', posY: '452905.39' };
  expect(busFix({ rows: [real] })).toMatchObject({ position: [37.575642, 126.95656] });
});
