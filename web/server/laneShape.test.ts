import { describe, expect, it } from 'vitest';
import { handleLane, readLane } from './laneShape';

const lane = { class: 2, type: 2, section: [{ graphPos: [{ x: 126.97, y: 37.55 }, { x: 126.971234567, y: 37.551 }] }, { graphPos: [{ x: 126.98, y: 37.56 }] }] };
const req = (obj: string) => new Request(`https://te-um.netlify.app/api/lane?obj=${obj}`, { headers: { 'sec-fetch-site': 'same-origin' } });
const env = { ODSAY_API_KEY: 'k' };

describe('lane geometry', () => {
  it('keeps sections apart, rounds to 5 decimals and drops single points', () => {
    expect(readLane(lane)).toEqual([[[37.55, 126.97], [37.551, 126.97123]]]);
    expect(readLane(undefined)).toEqual([]);
  });
  it('asks for all segments in one call with a zero base', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response(JSON.stringify({ result: { lane: [lane, lane] } })))) as unknown as typeof fetch;
    const r = await handleLane(req('4:2:426:422@2:2:205:216'), env, upstream);
    expect(decodeURIComponent(called)).toContain('mapObject=0:0@4:2:426:422@2:2:205:216');
    expect(((await r.json()) as { lanes: unknown[] }).lanes).toHaveLength(2);
  });
  it('refuses a URL typed into the address bar: ODsay calls are billed', async () => {
    const typed = new Request('https://te-um.netlify.app/api/lane?obj=2:2:1:2', { headers: { 'sec-fetch-site': 'none' } });
    expect((await handleLane(typed, env)).status).toBe(403);
  });
  it('rejects whole-line requests and reports ODsay errors', async () => {
    expect((await handleLane(req('2:2:-1:-1'), env)).status).toBe(400);
    expect((await handleLane(req(Array(25).fill('2:2:1:2').join('@')), env)).status).toBe(400);
    const denied = (async () => new Response(JSON.stringify({ error: [{ code: '500', message: 'denied' }] }))) as unknown as typeof fetch;
    expect(((await (await handleLane(req('2:2:1:2'), env, denied)).json()) as { upstreamError: string }).upstreamError).toBe('500 denied');
  });
});
