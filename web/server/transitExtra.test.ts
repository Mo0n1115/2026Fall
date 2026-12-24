import { describe, expect, it } from 'vitest';
import { handleBusPosition, handleTimetable } from './transitExtra';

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
});
