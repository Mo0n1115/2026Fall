import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canClaim, carLoads, claimFor, eligibleCars, type CarTable } from './carCrowding';
import { LINE4_MEASURED } from './line4';
import { stationKey } from './trainTracking';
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

const emptiestCar = (...a: Parameters<typeof eligibleCars>) => eligibleCars(...a)[0] ?? null;

describe('eligibleCars', () => {
  const loads = (cars: number[]) => ({ cars, average: Math.round(cars.reduce((a, b) => a + b) / cars.length), partial: false, boardAt: 0, basis: '' });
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

describe('claimFor', () => {
  const now = wed8;
  const ride = (over: object = {}, boardAt = now + 5 * 60_000) =>
    ({ ...leg(['상계', '노원']), wayCode: 2, from: { name: '불암산역' }, carLoads: { cars: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], average: 55, partial: false, boardAt, basis: '' }, ...over }) as unknown as TransitLeg;
  const ask = (l: TransitLeg) => claimFor(l, eligibleCars(l.carLoads!));
  it('offers only the cars below the average, best first', () => {
    expect(ask(ride())).toEqual({ station: '당고개', way: 2, slot: Math.floor((now + 300_000) / 600_000), cars: [1, 2, 3, 4, 5], loads: [10, 20, 30, 40, 50] });
  });
  it('knows every station on the platform signs, 서울역 too', () => {
    for (const name of ['서울역', '당고개역', '총신대입구(이수)역', '진접']) expect(ask(ride({ from: { name } }))).not.toBeNull();
  });
  it('asks nothing without a direction or for another station', () => {
    expect(ask(ride({ wayCode: undefined }))).toBeNull();
    expect(ask(ride({ from: { name: '금정' } }))).toBeNull();
  });
  it('shares out only rides of the coming day', () => {
    const can = (ms: number) => canClaim(ask(ride({}, now + ms))!, now);
    expect([can(-3600_000), can(0), can(3600_000), can(2 * 86_400_000)]).toEqual([false, true, true, false]);
  });
});

describe('the published table', () => {
  const real = JSON.parse(readFileSync(new URL('../../public/data/car-crowding.json', import.meta.url), 'utf8')) as CarTable;
  it('has ten plausible cars in every profile', () => {
    const all = Object.values(real.values).flatMap((v) => Object.values(v));
    expect(all.length).toBeGreaterThan(1900);
    expect(all.every((p) => p.length === 10 && p.every((n) => Number.isInteger(n) && n >= 0 && n < 250))).toBe(true);
  });
  it('names the stations that can be asked for', () => {
    expect([...new Set(Object.keys(real.values).flatMap((k) => k.split('>').map(stationKey)))].sort()).toEqual([...LINE4_MEASURED].sort());
  });
  it('covers both ways between 진접 and 사당', () => {
    for (const s of ['진접>오남', '당고개>상계', '서울역>회현', '총신대입구>사당', '사당>총신대입구', '회현>서울역', '오남>진접']) expect(real.values[s]?.['weekday|18']).toHaveLength(10);
  });
});
