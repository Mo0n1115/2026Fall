import { describe, expect, it } from 'vitest';
import { sampleSubway } from './fixtures';
import { handleSubwayArrivals, normalizeSubway, parseKst } from './subwayArrivals';

describe('normalizeSubway', () => {
  it('maps line ids, keeps messages and only positive countdowns', () => {
    const { trains } = normalizeSubway(sampleSubway);
    expect(trains.map((t) => t.line)).toEqual(['2호선', '2호선', '신분당선']);
    expect(trains[0]).toMatchObject({ seconds: 120, heading: '성수행 - 역삼방면', updown: '내선' });
    expect(trains[1]).toMatchObject({ seconds: null, message: '전역 도착' });
    expect(trains[0]!.receivedAt).toBe(Date.parse('2026-12-02T15:30:00+09:00'));
  });
  it('reports upstream errors and tolerates junk', () => {
    expect(normalizeSubway({ code: 'INFO-200', message: '해당하는 데이터가 없습니다.' }).error).toMatch(/INFO-200/);
    expect(normalizeSubway(null).trains).toEqual([]);
    expect(parseKst('nope')).toBeNull();
  });
});

describe('handleSubwayArrivals', () => {
  const env = { SEOUL_SUBWAY_API_KEY: 'k/1' };
  const req = (q: string) => new Request(`https://teum.netlify.app/api/arrivals/subway?${q}`, { headers: { 'sec-fetch-site': 'same-origin' } });

  it('strips 역, encodes the key in the path and hides it', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response(JSON.stringify({ ...sampleSubway, echo: 'k/1' })))) as unknown as typeof fetch;
    const r = await handleSubwayArrivals(req('station=강남역'), env, upstream);
    expect(called).toBe(`http://swopenAPI.seoul.go.kr/api/subway/k%2F1/json/realtimeStationArrival/0/30/${encodeURIComponent('강남')}`);
    const body = (await r.json()) as { station: string; trains: unknown[] };
    expect(body.station).toBe('강남');
    expect(body.trains).toHaveLength(3);
    expect(JSON.stringify(body)).not.toContain('k/1');
  });
  it('validates input and the caller', async () => {
    expect((await handleSubwayArrivals(req('station='), env)).status).toBe(400);
    expect((await handleSubwayArrivals(req('station=강남'), {})).status).toBe(500);
    const cross = new Request('https://teum.netlify.app/api/arrivals/subway?station=강남', { headers: { 'sec-fetch-site': 'cross-site' } });
    expect((await handleSubwayArrivals(cross, env)).status).toBe(403);
  });
});
