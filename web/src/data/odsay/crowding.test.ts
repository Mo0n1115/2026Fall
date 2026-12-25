import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeBus } from '../../../server/busArrivals';
import { sampleBus } from '../../../server/fixtures';
import type { CongestionTable } from '../../domain/subwayCongestion';
import type { ArrivalSnapshot, Leg, Route, TransitLeg } from '../../domain/types';
import { addCrowding } from './crowding';
import { busSnapshot } from '../realtime/bus';

const table = JSON.parse(readFileSync(new URL('../../../public/data/subway-congestion.json', import.meta.url), 'utf8')) as CongestionTable;
const P = (name: string) => ({ id: name, name, position: [37.5, 127] as const });
const walk = (sec: number): Leg => ({ mode: 'WALK', duration: sec, distance: 100, from: P('a'), to: P('b'), path: [] });
const bus = (arsId: string, duration = 600): Leg => ({
  mode: 'BUS', line: '2412', headsign: '', stops: 5, duration, distance: 3000, from: P('정류장'), to: P('정류장2'), path: [],
  congestion: null, busStop: { arsId, routeIds: ['100100391'], routeNames: ['2412'] },
});
const subway: Leg = {
  mode: 'SUBWAY', line: '4호선', headsign: '당고개', stops: 1, duration: 120, distance: 1000, from: P('사당역'), to: P('총신대입구역'), path: [],
  congestion: null, stopNames: ['사당', '총신대입구'],
};
const route = (legs: Leg[]): Route => ({ id: 'r', legs, duration: 1, transfers: 0, walkDistance: 0, source: 'forecast' });
const departAt = Date.parse('2026-12-02T08:00:00+09:00');

const payload = { arsId: '02145', observedAt: departAt, routes: normalizeBus(sampleBus).routes };
const snap = (vehicles: { at: number; message?: string }[]): ArrivalSnapshot => ({
  source: 'realtime', observedAt: departAt, validForMs: 60_000,
  vehicles: vehicles.map((v, i) => ({ id: `${i}`, arrivalAt: departAt + v.at * 1000, message: v.message })),
});
const ride = (interval?: number): Leg => ({ ...bus('02145'), interval }) as Leg;

describe('addCrowding', () => {
  it('uses statistics for subway and live crowding only for a bus boarded soon', async () => {
    const live = async (leg: TransitLeg) => (leg.mode === 'BUS' ? busSnapshot(leg, payload) : null);
    const [r] = await addCrowding([route([walk(120), bus('02145'), walk(60), subway, walk(900), bus('02145')])], departAt, table, live);
    const legs = r!.legs;
    expect(legs[1]!.mode === 'BUS' && legs[1]!.congestion).toMatchObject({ level: 1, source: 'realtime' });
    expect(legs[3]!.mode === 'SUBWAY' && legs[3]!.congestion).toMatchObject({ source: 'statistic' });
    expect(legs[5]!.mode === 'BUS' && legs[5]!.congestion).toBeNull(); // boarded ~30 min later: no live crowding
  });
  it('takes the crowding of the bus the rider can catch, not of one that has left by then', async () => {
    const live = async (): Promise<ArrivalSnapshot> => ({ ...snap([]), vehicles: [
      { id: 'a', arrivalAt: departAt + 60_000, crowd: 3 },
      { id: 'b', arrivalAt: departAt + 400_000, crowd: 1 },
    ] });
    const [r] = await addCrowding([route([walk(300), bus('02145')])], departAt, table, live);
    expect((r!.legs[1] as TransitLeg).congestion).toMatchObject({ level: 1 });
  });
  it('leaves crowding empty when sources are unavailable', async () => {
    const [r] = await addCrowding([route([bus('02145'), subway])], departAt, null, async () => null);
    expect(r!.legs.every((l) => l.mode === 'WALK' || !l.congestion)).toBe(true);
  });
  const waits = async (legs: Leg[], live: ArrivalSnapshot | null) => {
    const [r] = await addCrowding([route(legs)], departAt, null, async () => live);
    return { duration: r!.duration, waits: r!.legs.flatMap((l) => (l.mode === 'WALK' || !l.wait ? [] : [[l.wait.seconds, l.wait.source]])) };
  };
  it('waits for the first vehicle the rider can still catch, then half the interval', async () => {
    expect(await waits([walk(300), ride(10), ride(12)], snap([{ at: 120 }, { at: 480 }]))).toEqual({ duration: 1 + 180 + 360, waits: [[180, 'live'], [360, 'interval']] });
  });
  it('never counts a missing countdown or interval as no wait', async () => {
    expect((await waits([walk(300), ride(10)], snap([{ at: NaN, message: '출발대기' }]))).waits).toEqual([[300, 'interval']]);
    expect((await waits([ride(), subway], null)).waits).toEqual([[480, 'assumed'], [240, 'assumed']]);
  });
  it('marks a stop whose service is over', async () => {
    const [r] = await addCrowding([route([ride(10)])], departAt, null, async () => snap([{ at: NaN, message: '운행종료' }]));
    expect(r!.legs[0]!.mode === 'BUS' && r!.legs[0]!.wait?.ended).toBe(true);
  });
  it('adds car loads only where a table is given and the line is measured', async () => {
    const four = { ...subway, line: '4호선', stopNames: ['가', '나'] } as Leg;
    const cars = { line: '4호선', basis: '', values: { '가>나': { 'weekday|8': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } } };
    const [r] = await addCrowding([route([four, bus('02145')])], departAt, null, async () => null, cars);
    expect(r!.legs.map((l) => (l.mode === 'WALK' ? null : l.carLoads?.average ?? null))).toEqual([6, null]);
  });
});
