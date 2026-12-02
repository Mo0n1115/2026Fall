import { describe, expect, it } from 'vitest';
import { samplePositions } from './fixtures';
import { handleSubwayArrivals } from './subwayArrivals';
import { handleSubwayPosition, normalizePositions } from './subwayPosition';

const same = { 'sec-fetch-site': 'same-origin' };

describe('normalizePositions', () => {
  it('maps the documented fields and drops incomplete rows', () => {
    const { trains } = normalizePositions(samplePositions);
    expect(trains).toHaveLength(2);
    expect(trains[0]).toMatchObject({ trainNo: '2241', station: '강남', status: '2', updown: '0', terminal: '성수', express: false, last: false });
    expect(trains[0]!.receivedAt).toBe(Date.parse('2026-12-02T15:31:00+09:00'));
  });
  it('reports API errors', () => {
    expect(normalizePositions({ errorMessage: { code: 'INFO-200', message: '해당하는 데이터가 없습니다.' } }).error).toMatch(/INFO-200/);
  });
});

describe('handleSubwayPosition', () => {
  it('requests the line with the key in the path and hides it', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response(JSON.stringify(samplePositions)))) as unknown as typeof fetch;
    const r = await handleSubwayPosition(new Request('https://t.netlify.app/api/position/subway?line=2호선', { headers: same }), { SEOUL_SUBWAY_API_KEY: 'k' }, upstream);
    expect(called).toBe(`http://swopenAPI.seoul.go.kr/api/subway/k/json/realtimePosition/0/300/${encodeURIComponent('2호선')}`);
    expect(((await r.json()) as { trains: unknown[] }).trains).toHaveLength(2);
    expect((await handleSubwayPosition(new Request('https://t.netlify.app/api/position/subway?line=', { headers: same }), { SEOUL_SUBWAY_API_KEY: 'k' })).status).toBe(400);
  });
});

describe('station aliases', () => {
  it('uses the official spelling for listed stations', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response('{"realtimeArrivalList":[]}'))) as unknown as typeof fetch;
    await handleSubwayArrivals(new Request('https://t.netlify.app/api/arrivals/subway?station=공릉역', { headers: same }), { SEOUL_SUBWAY_API_KEY: 'k' }, upstream);
    expect(decodeURIComponent(called)).toMatch(/공릉\(서울산업대입구\)$/);
    await handleSubwayArrivals(new Request('https://t.netlify.app/api/arrivals/subway?station=대모산입구역', { headers: same }), { SEOUL_SUBWAY_API_KEY: 'k' }, upstream);
    expect(decodeURIComponent(called)).toMatch(/\/대모산$/);
  });
});
