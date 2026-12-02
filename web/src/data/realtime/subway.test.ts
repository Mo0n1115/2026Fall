import { describe, expect, it } from 'vitest';
import { sampleSubway } from '../../../server/fixtures';
import { normalizeSubway } from '../../../server/subwayArrivals';
import type { TransitLeg } from '../../domain/types';
import { subwaySnapshot } from './subway';

const payload = { station: '강남', observedAt: Date.parse('2026-12-02T15:30:10+09:00'), trains: normalizeSubway(sampleSubway).trains };
const leg = (line: string, headsign: string) =>
  ({ mode: 'SUBWAY', line, headsign, from: { name: '강남역' } }) as unknown as TransitLeg;

describe('subwaySnapshot', () => {
  it('keeps only the same line and direction', () => {
    const s = subwaySnapshot(leg('2호선', '역삼'), payload)!;
    expect(s.source).toBe('realtime');
    expect(s.vehicles).toHaveLength(1);
    expect(s.vehicles[0]!.arrivalAt).toBe(Date.parse('2026-12-02T15:32:00+09:00'));
  });
  it('keeps message-only trains and orders imminent ones first', () => {
    const s = subwaySnapshot(leg('2호선', '교대'), payload)!;
    expect(Number.isNaN(s.vehicles[0]!.arrivalAt)).toBe(true);
    expect(s.vehicles[0]!.message).toBe('전역 도착 · 신도림행');
  });
  it('returns null rather than guess when the direction does not match', () => {
    expect(subwaySnapshot(leg('2호선', '잠실'), payload)).toBeNull();
    expect(subwaySnapshot(leg('2호선', ''), payload)).toBeNull();
    expect(subwaySnapshot(leg('3호선', '역삼'), payload)).toBeNull();
  });
  it('uses the next station from the stop list when ODsay way is a far station', () => {
    const l = { ...leg('2호선', '잠실'), stopNames: ['강남', '역삼', '선릉'] } as TransitLeg;
    expect(subwaySnapshot(l, payload)!.vehicles[0]!.trainNo).toBe('2241');
    const other = { ...leg('2호선', '잠실'), stopNames: ['강남', '교대'] } as TransitLeg;
    expect(subwaySnapshot(other, payload)!.vehicles[0]!.message).toMatch(/신도림행/);
  });

  it('matches other line names', () => {
    expect(subwaySnapshot(leg('신분당선', '양재'), payload)!.vehicles).toHaveLength(1);
  });
});
