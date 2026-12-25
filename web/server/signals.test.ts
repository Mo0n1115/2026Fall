import { beforeEach, describe, expect, it } from 'vitest';
import { clearSignalCaches, handleSignals, parseKstStamp, pedestrianSignals, phaseOf, readPage, unitsPerSecond } from './signals';

const mapRows = [
  { stdgCd: '1100000000', crsrdId: '1', crsrdNm: '이촌역앞', mapCtptIntLat: '37.5231971000', mapCtptIntLot: '126.9713254000' },
  { stdgCd: '1100000000', crsrdId: '2', crsrdNm: '먼 교차로', mapCtptIntLat: '37.60', mapCtptIntLot: '127.05' },
];
const sigRow = {
  crsrdId: '1', totDt: '2026-12-22 10:04:01.587',
  ntPdsgRmndCs: '2350', ntPdsgSttsNm: 'protected-Movement-Allowed',
  etPdsgRmndCs: '4100', etPdsgSttsNm: 'stop-And-Remain',
  stPdsgRmndCs: '36001', stPdsgSttsNm: 'permissive-clearance',
  wtStsgRmndCs: '1138', wtStsgSttsNm: 'protected-Movement-Allowed',
};
const page = (rows: unknown[]) => ({ response: { header: { resultCode: 'K0', resultMsg: 'NORMAL_SERVICE' }, body: { totalCount: String(rows.length), pageNo: '1', numOfRows: '1000', items: { item: rows } } } });

describe('signal parsing', () => {
  it('maps SPaT phase names', () => {
    expect(['protected-Movement-Allowed', 'permissive-Movement-Allowed', 'protected-clearance', 'stop-And-Remain', 'stop-Then-Proceed', 'dark', ''].map(phaseOf))
      .toEqual(['go', 'clear', 'clear', 'stop', 'stop', 'unknown', 'unknown']);
  });
  it('follows a live Seoul walk: green, then flashing, then red', () => {
    const live = ['protected-Movement-Allowed', 'permissive-Movement-Allowed', 'permissive-Movement-Allowed', 'stop-And-Remain'];
    expect(live.map(phaseOf)).toEqual(['go', 'clear', 'clear', 'stop']);
  });
  it('parses both timestamp formats as KST', () => {
    expect(parseKstStamp('20261208151832')).toBe(Date.parse('2026-12-08T15:18:32+09:00'));
    expect(parseKstStamp('2026-03-12 10:04:01.587')).toBe(Date.parse('2026-03-12T10:04:01.587+09:00'));
    expect(parseKstStamp('')).toBeNull();
  });
  it('keeps pedestrian signals only, centiseconds → seconds, sentinels → null', () => {
    expect(pedestrianSignals(sigRow)).toEqual([
      { dir: 'nt', label: '북', phase: 'go', remaining: 23.5 },
      { dir: 'et', label: '동', phase: 'stop', remaining: 41 },
      { dir: 'st', label: '남', phase: 'clear', remaining: null },
    ]);
  });
  it('uses milliseconds for Ulsan (checked against live data) and centiseconds elsewhere', () => {
    expect(unitsPerSecond('3100000000')).toBe(1000);
    expect(unitsPerSecond('1100000000')).toBe(100);
    const ulsan = { etPdsgRmndCs: '126000', etPdsgSttsNm: 'stop-And-Remain', wtPdsgRmndCs: '400000', wtPdsgSttsNm: 'stop-And-Remain' };
    expect(pedestrianSignals(ulsan, 1000)).toEqual([
      { dir: 'et', label: '동', phase: 'stop', remaining: 126 },
      { dir: 'wt', label: '서', phase: 'stop', remaining: null },
    ]);
  });
  it('treats the live "K3" no-data answer as empty', () => {
    expect(readPage({ response: { header: { resultCode: 'K3', resultMsg: 'NODATA_ERROR' }, body: {} } })).toEqual({ rows: [], total: 0 });
  });

  it('reads pages with and without the response wrapper, and errors', () => {
    expect(readPage(page(mapRows)).rows).toHaveLength(2);
    expect(readPage({ header: { resultCode: 'K0' }, body: { totalCount: '1', items: { item: mapRows[0] } } }).rows).toHaveLength(1);
    expect(readPage({ response: { header: { resultCode: 'K30', resultMsg: 'SERVICE_KEY_IS_NOT_REGISTERED_ERROR' }, body: {} } }).error).toMatch(/K30/);
  });
});

describe('handleSignals', () => {
  beforeEach(clearSignalCaches);
  const req = (q: string) => new Request(`https://te-um.netlify.app/api/signals?${q}`, { headers: { 'sec-fetch-site': 'same-origin' } });
  const env = { DATA_GO_KR_API_KEY: 'k+1/=' };

  const seoulRow = (over: Record<string, unknown> = {}) => ({
    itstId: '1', regDt: new Date(Date.now() - 2_000).toISOString(),
    etPdsgRmdrCs: 70.0, etPdsgStatNm: 'permissive-Movement-Allowed',
    stPdsgRmdrCs: 230.0, stPdsgStatNm: 'stop-And-Remain', ntPdsgRmdrCs: null, ntPdsgStatNm: null, ...over,
  });
  const upstreamWith = (row: unknown, calls: string[]) =>
    (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(url.includes('crsrd_map_info') ? page(mapRows) : [row]));
    }) as unknown as typeof fetch;
  type Body = { intersections: { id: string; ageMs: number | null; signals: { dir: string; remaining: number | null }[] }[]; upstreamError?: string };
  const seoulEnv = { ...env, TDATA_API_KEY: 'tk' };

  it('reads Seoul pedestrian signals from T-Data in tenths of a second', async () => {
    const calls: string[] = [];
    const r = await handleSignals(req('lat=37.5232&lng=126.9714'), seoulEnv, upstreamWith(seoulRow(), calls));
    const body = (await r.json()) as Body;
    expect(body.intersections[0]!.signals.map((s) => [s.dir, s.remaining])).toEqual([['et', 7], ['st', 23]]);
    expect(body.intersections[0]!.ageMs).toBeGreaterThanOrEqual(2_000);
    expect(calls[1]).toBe('https://t-data.seoul.go.kr/apig/apiman-gateway/tapi/v2xSignalPhaseTimingFusionCurrentInfo/1.0?apikey=tk&type=json&pageNo=1&numOfRows=1&itstId=1');
    await handleSignals(req('lat=37.5232&lng=126.9714'), seoulEnv, upstreamWith(seoulRow(), calls));
    expect(calls).toHaveLength(2); // both cached
  });
  it('drops old Seoul states and reports a missing T-Data key', async () => {
    const old = seoulRow({ regDt: new Date(Date.now() - 60_000).toISOString() });
    const r = await handleSignals(req('lat=37.5232&lng=126.9714'), seoulEnv, upstreamWith(old, []));
    expect(((await r.json()) as Body).intersections[0]).toMatchObject({ ageMs: null, signals: [] });
    clearSignalCaches();
    const ahead = seoulRow({ regDt: new Date(Date.now() + 40_000).toISOString() });
    const f = await handleSignals(req('lat=37.5232&lng=126.9714'), seoulEnv, upstreamWith(ahead, []));
    expect(((await f.json()) as Body).intersections[0]).toMatchObject({ ageMs: null, signals: [] });
    clearSignalCaches();
    const m = await handleSignals(req('lat=37.5232&lng=126.9714'), env, upstreamWith(seoulRow(), []));
    expect(((await m.json()) as Body).upstreamError).toBe('server-missing-tdata-key');
  });
  it('asks T-Data only about the junction of a crosswalk, and about none when two are in reach', async () => {
    const calls: string[] = [];
    // The test junction is at 37.5232, 126.9714; 0.0002 of latitude is about 22 m.
    const ask = (points: string) => handleSignals(req(`lat=37.5232&lng=126.9714&at=${points}`), seoulEnv, upstreamWith(seoulRow(), calls));
    const tdata = () => calls.filter((c) => c.includes('t-data')).length;
    const body = (await (await ask('37.5234,126.9714;37.5230,126.9714')).json()) as Body;
    expect(tdata()).toBe(1);
    expect(body.intersections[0]!.signals.length).toBeGreaterThan(0);
    clearSignalCaches();
    calls.length = 0;
    await ask('37.5250,126.9714'); // no junction in reach
    expect(tdata()).toBe(0);
    expect((await ask('x')).status).toBe(400);
  });
  it('uses no junction list with a page missing, and does not ask again at once', async () => {
    const calls: string[] = [];
    const first = { ...page(mapRows).response, body: { ...page(mapRows).response.body, totalCount: '4' } };
    const f = (async (url: string) => {
      calls.push(url);
      if (!url.includes('crsrd_map_info')) return new Response(JSON.stringify([seoulRow()]));
      return new Response(url.includes('pageNo=1&') ? JSON.stringify({ response: first }) : 'busy');
    }) as unknown as typeof fetch;
    for (let i = 0; i < 2; i++) {
      const body = (await (await handleSignals(req('lat=37.5232&lng=126.9714'), seoulEnv, f)).json()) as Body;
      expect(body.intersections).toEqual([]);
      expect(body.upstreamError).toMatch(/not-json/);
    }
    expect(calls).toHaveLength(2);
  });
  it('skips the signal call when nothing is near, and validates input', async () => {
    let n = 0;
    const upstream = (async () => (n++, new Response(JSON.stringify(page(mapRows))))) as unknown as typeof fetch;
    const r = await handleSignals(req('lat=37.45&lng=126.70'), env, upstream);
    expect(((await r.json()) as { intersections: unknown[] }).intersections).toEqual([]);
    expect(n).toBe(1);
    expect((await handleSignals(req('lat=0&lng=0'), env)).status).toBe(400);
    expect((await handleSignals(req('lat=37.5&lng=127'), {})).status).toBe(500);
  });
});
