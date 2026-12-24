import { describe, expect, it } from 'vitest';
import rows from './timetable.fixture.json';
import { departures, findStationId, serviceNow } from './timetable';

describe('timetable', () => {
  it('reads real rows, keeping after-midnight trains at the end', () => {
    const list = departures(rows);
    expect(list[0]).toMatchObject({ time: '05:30' });
    expect(list.at(-1)!.minute).toBeGreaterThanOrEqual(24 * 60);
    expect(list.find((d) => d.time === '00:08')!.end).toBe('불암산(당고개)');
  });
  it('matches station and line, or nothing', () => {
    const found = [
      { subwayStationId: 'A', subwayStationName: '서울역', subwayRouteName: '공항' },
      { subwayStationId: 'B', subwayStationName: '서울역', subwayRouteName: '4호선' },
    ];
    expect(findStationId(found, '서울역', '4호선')).toBe('B');
    expect(findStationId(found, '서울역', '공항철도')).toBe('A');
    expect(findStationId(found, '서울역', '2호선')).toBeNull();
  });
  it('knows the service day in Korea', () => {
    expect(serviceNow(Date.parse('2026-12-25T00:30:00+09:00')).day).toBe('weekday'); // still Thursday's trains
    expect(serviceNow(Date.parse('2026-12-25T12:00:00+09:00')).day).toBe('holiday');
  });
});
