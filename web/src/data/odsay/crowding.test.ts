import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeBus } from '../../../server/busArrivals';
import { sampleBus } from '../../../server/fixtures';
import type { CongestionTable } from '../../domain/subwayCongestion';
import type { Leg, Route } from '../../domain/types';
import { addCrowding } from './crowding';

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

describe('addCrowding', () => {
  it('uses statistics for subway and live crowding only for a bus boarded soon', async () => {
    let calls = 0;
    const payload = { arsId: '02145', observedAt: departAt, routes: normalizeBus(sampleBus).routes };
    const fetchBus = async () => (calls++, payload);
    const [r] = await addCrowding([route([walk(120), bus('02145'), walk(60), subway, walk(900), bus('02145')])], departAt, table, fetchBus);
    const legs = r!.legs;
    expect(legs[1]!.mode === 'BUS' && legs[1]!.congestion).toMatchObject({ level: 1, source: 'realtime' });
    expect(legs[3]!.mode === 'SUBWAY' && legs[3]!.congestion).toMatchObject({ source: 'statistic', basis: '평일 8시00분 통계' });
    expect(legs[5]!.mode === 'BUS' && legs[5]!.congestion).toBeNull(); // boarded ~30 min later: no live crowding
    expect(calls).toBe(1); // one request per stop
  });
  it('leaves crowding empty when sources are unavailable', async () => {
    const [r] = await addCrowding([route([bus('02145'), subway])], departAt, null, async () => null);
    expect(r!.legs.every((l) => l.mode === 'WALK' || l.congestion === null)).toBe(true);
  });
});
