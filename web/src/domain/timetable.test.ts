import { describe, expect, it } from 'vitest';
import rows from './timetable.fixture.json';
import { departures, findStationId, searchName, serviceNow } from './timetable';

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
  it('matches the names TAGO really returns', () => {
    const r = (subwayStationId: string, subwayStationName: string, subwayRouteName: string) => ({ subwayStationId, subwayStationName, subwayRouteName });
    const found = [
      r('MTRS14419', '한성대입구(삼선교)', '4호선'),
      r('MTRS12243', '충정로(경기대입구)', '2호선'),
      r('MTRKRK1K243', '수원시청(경기도문화의전당)', '수인분당'),
      r('MTRKRK1K245', '수원', '수인분당'),
      r('MTRDJ10011', '시청', '1호선'),
      r('MTRS11', '시청', '1호선'),
      r('MTRS11150', '서울역', '1호선'),
    ];
    expect(findStationId(found, '한성대입구역', '4호선')).toBe('MTRS14419');
    expect(findStationId(found, '충정로역', '2호선')).toBe('MTRS12243');
    expect(findStationId(found, '수원역', '수인.분당선')).toBe('MTRKRK1K245');
    expect(findStationId(found, '시청', '1호선')).toBe('MTRS11');
    expect(findStationId(found, '서울역', '1호선')).toBe('MTRS11150');
    expect(searchName('서울역')).toBe('서울');
  });
  it('knows the service day in Korea', () => {
    expect(serviceNow(Date.parse('2026-12-25T00:30:00+09:00')).day).toBe('weekday'); // still Thursday's trains
    expect(serviceNow(Date.parse('2026-12-25T12:00:00+09:00')).day).toBe('holiday');
  });
});
