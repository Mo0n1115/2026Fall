import { describe, expect, it } from 'vitest';
import { handleBusPosition, handleExits, handleTimetable } from './transitExtra';

const env = { DATA_GO_KR_API_KEY: 'se+cr/et=' };
const req = (path: string) => new Request(`https://x.test${path}`, { headers: { 'sec-fetch-site': 'same-origin' } });

describe('timetable and bus position', () => {
  it('calls only fixed operations and never echoes the key', async () => {
    const urls: string[] = [];
    const upstream = (async (u: string) => {
      urls.push(u);
      return new Response(`bad key se+cr/et= ${encodeURIComponent('se+cr/et=')}`, { status: 401 });
    }) as unknown as typeof fetch;
    const res = await handleTimetable(req('/api/timetable?stationId=MTR1&day=01&dir=U'), env, upstream);
    const text = await res.text();
    expect(urls[0]).toContain('/SubwayInfo/GetSubwaySttnAcctoSchdulList?');
    expect(text).toContain('HTTP 401');
    expect(text).not.toContain('se+cr');
    expect(text).not.toContain(encodeURIComponent('se+cr/et='));
    expect((await handleTimetable(req('/api/timetable?stationId=../x&day=01&dir=U'), env, upstream)).status).toBe(400);
    expect((await handleBusPosition(req('/api/buspos?vehId=abc'), env, upstream)).status).toBe(400);
  });
  it('reads one bus', async () => {
    const upstream = (async () => Response.json({ msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ vehId: '111033115' }] } })) as unknown as typeof fetch;
    expect(await (await handleBusPosition(req('/api/buspos?vehId=111033115'), env, upstream)).json()).toMatchObject({ rows: [{ vehId: '111033115' }] });
  });
  it('reads the doors at a station, and tells no data from a refusal', async () => {
    const urls: string[] = [];
    const ask = async (path: string, body: unknown) => {
      const upstream = (async (u: string) => (urls.push(decodeURIComponent(u)), typeof body === 'string' ? new Response(body) : Response.json(body))) as unknown as typeof fetch;
      const res = await handleExits(req(path), env, upstream);
      return { status: res.status, ...((await res.json()) as { rows?: unknown[]; upstreamError?: string }) };
    };
    const item = { stnNm: '창동', upbdnbSe: '상행', qckgffVhclDoorNo: '3-4', plfmCmgFac: '계단', crtrYmd: '20260901' };
    const good = await ask('/api/exits?line=4&station=' + encodeURIComponent('창동(테스트)역'), { response: { header: { resultCode: '00' }, body: { items: { item: [item] }, totalCount: 1 } } });
    expect(good.rows).toEqual([{ station: '창동', way: '상행', door: '3-4', facility: '계단' }]);
    expect(urls[0]).toMatch(/B553766\/inout\/getFstExit\?.*lineNm=4호선&stnNm=창동$/);
    expect((await ask('/api/exits?line=4&station=창동', { response: { header: { resultCode: '03', resultMsg: 'NODATA_ERROR' }, body: {} } })).upstreamError).toBeUndefined();
    expect((await ask('/api/exits?line=4&station=창동', '<r><returnAuthMsg>SERVICE_ACCESS_DENIED_ERROR</returnAuthMsg></r>')).upstreamError).toContain('DENIED');
    expect((await ask('/api/exits?line=9&station=창동', '')).status).toBe(400);
  });
});
