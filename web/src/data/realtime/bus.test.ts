import { describe, expect, it } from 'vitest';
import { normalizeBus } from '../../../server/busArrivals';
import { sampleBus } from '../../../server/fixtures';
import type { TransitLeg } from '../../domain/types';
import { busSnapshot } from './bus';

const payload = { arsId: '02145', observedAt: 1_000_000, routes: normalizeBus(sampleBus).routes };
const leg = (routeIds: string[], routeNames: string[]) => ({ mode: 'BUS', busStop: { arsId: '02145', routeIds, routeNames } }) as unknown as TransitLeg;

describe('busSnapshot', () => {
  it('uses only the leg routes, with real crowding', () => {
    const s = busSnapshot(leg(['100100391'], ['2412']), payload)!;
    expect(s.source).toBe('realtime');
    expect(s.vehicles.map((v) => v.arrivalAt)).toEqual([1_000_000 + 151_000, 1_000_000 + 720_000]);
    expect(s.vehicles[0]).toMatchObject({ crowd: 1, label: undefined });
    expect(s.vehicles[1]!.crowd).toBe(3);
  });
  it('merges several routes, imminent buses first, and labels them', () => {
    const s = busSnapshot(leg([], ['2412', '341']), payload)!;
    expect(s.vehicles.map((v) => [v.label, v.message])).toEqual([
      ['341', '곧 도착'],
      ['2412', '2분31초후[2번째 전]'],
      ['2412', '12분후[9번째 전]'],
      ['341', '운행종료'],
    ]);
    // Each bus keeps its own crowding.
    expect(s.vehicles.map((v) => v.crowd)).toEqual([2, 1, 3, undefined]);
  });
  it('reports seats when the operator provides them, and null for unknown routes', () => {
    expect(busSnapshot(leg([], ['M4101']), payload)!.vehicles[0]!.seats).toBe(12);
    expect(busSnapshot(leg(['x'], ['9999']), payload)).toBeNull();
  });
});
