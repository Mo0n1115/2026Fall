import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carLoads, emptiestCar, type CarTable } from './carCrowding';
import type { TransitLeg } from './types';

const flat = (v: number) => new Array<number>(10).fill(v);
const table: CarTable = {
  line: '4호선',
  basis: '2026년 8~10월',
  values: {
    '총신대입구>동작': { 'weekday|8': [90, 80, 70, 60, 50, 60, 70, 80, 90, 100], 'holiday|8': flat(20) },
    '동작>이촌': { 'weekday|8': flat(50) },
    '상계>당고개': { 'weekday|0': flat(1), 'weekday|24': flat(9) },
  },
};
const leg = (stopNames: string[], line = '수도권 4호선', duration = 240) => ({ mode: 'SUBWAY', line, duration, stopNames }) as unknown as TransitLeg;
const at = (t: string) => Date.parse(`${t}+09:00`);
const wed8 = at('2026-12-02T08:10:00');

describe('carLoads', () => {
  it('averages each car over the ride, whatever subtitle the station has', () => {
    const r = carLoads(leg(['총신대입구(이수)', '동작(현충원)', '이촌']), wed8, table)!;
    expect(r.cars).toEqual([70, 65, 60, 55, 50, 55, 60, 65, 70, 75]);
    expect(r).toMatchObject({ average: 63, partial: false, basis: '2026년 8~10월 평일 8시대' });
  });
  it('uses the holiday table on weekends and public holidays', () => {
    for (const day of ['2026-12-05', '2026-12-06', '2026-12-25']) expect(carLoads(leg(['총신대입구', '동작']), at(`${day}T08:10:00`), table)?.average).toBe(20);
  });
  it('counts trains after midnight to the evening before, and knows the renamed station', () => {
    expect(carLoads(leg(['상계', '불암산']), at('2026-12-03T00:20:00'), table)?.average).toBe(9);
  });
  it('says so when part is unmeasured, and nothing when most is, or on another line, way or hour', () => {
    expect(carLoads(leg(['총신대입구', '동작', '가상']), wed8, table)?.partial).toBe(true);
    expect(carLoads(leg(['총신대입구', '동작', '가', '나']), wed8, table)).toBeNull();
    expect(carLoads(leg(['총신대입구', '동작'], '2호선'), wed8, table)).toBeNull();
    expect(carLoads(leg(['동작', '총신대입구']), wed8, table)).toBeNull();
    expect(carLoads(leg(['총신대입구', '동작']), at('2026-12-02T14:00:00'), table)).toBeNull();
  });
});

describe('emptiestCar', () => {
  const loads = (cars: number[]) => ({ cars, average: Math.round(cars.reduce((a, b) => a + b) / cars.length), partial: false, basis: '' });
  const v = loads([90, 80, 70, 60, 50, 60, 70, 80, 90, 100]);
  it('names the door of that car on the side of the quick door', () => {
    expect(emptiestCar(v, '3-4')).toEqual({ car: 5, load: 50, door: '5-1' });
    expect(emptiestCar(v, '10-1')?.door).toBe('5-4');
    expect(emptiestCar(v, '5-2')?.door).toBe('5-2');
    expect(emptiestCar(v)).toMatchObject({ car: 5, door: null });
  });
  it('prefers the nearer of equally empty cars', () => {
    expect(emptiestCar(loads([40, 80, 80, 80, 80, 80, 80, 80, 80, 40]), '9-1')?.door).toBe('10-1');
  });
  it('recommends nothing when the cars are alike', () => {
    expect(emptiestCar(loads([50, 51, 52, 50, 51, 52, 50, 51, 52, 49]))).toBeNull();
  });
});

describe('the published table', () => {
  const real = JSON.parse(readFileSync(new URL('../../public/data/car-crowding.json', import.meta.url), 'utf8')) as CarTable;
  it('has ten plausible cars in every profile', () => {
    const all = Object.values(real.values).flatMap((v) => Object.values(v));
    expect(all.length).toBeGreaterThan(1900);
    expect(all.every((p) => p.length === 10 && p.every((n) => Number.isInteger(n) && n >= 0 && n < 250))).toBe(true);
  });
  it('covers both ways between 진접 and 사당', () => {
    for (const s of ['진접>오남', '당고개>상계', '서울역>회현', '총신대입구>사당', '사당>총신대입구', '회현>서울역', '오남>진접']) expect(real.values[s]?.['weekday|18']).toHaveLength(10);
  });
});
