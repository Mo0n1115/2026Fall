import { describe, expect, it } from 'vitest';
import { handleWalk, parsePairs, readWalk } from './walkPath';

const from: [number, number] = [37.55, 126.97];
const to: [number, number] = [37.551, 126.972];
const ok = {
  hasPathResult: true,
  recommend: {
    routes: [
      { facility: 0, coordinate: [{ x: 126.97, y: 37.55 }, { x: 126.971, y: 37.5503 }] },
      { facility: 1, coordinate: [{ x: 126.971, y: 37.5503 }, { x: 126.9713, y: 37.5506 }] },
      { facility: 0, coordinate: { x: 126.972, y: 37.551 } },
    ],
  },
};

describe('readWalk', () => {
  it('joins segments, accepts a single coordinate object and marks crosswalks', () => {
    const r = readWalk(ok, from, to);
    expect(r.ok && r.points).toEqual([[37.55, 126.97], [37.5503, 126.971], [37.5506, 126.9713], [37.551, 126.972]]);
    expect(r.ok && r.crossings).toHaveLength(1);
  });
  it('joins a one-point crosswalk to the previous point so it can be drawn', () => {
    const r = readWalk({ hasPathResult: true, recommend: { routes: [{ facility: 0, coordinate: { x: 126.97, y: 37.55 } }, { facility: 1, coordinate: { x: 126.972, y: 37.551 } }] } }, from, to);
    expect(r.ok && r.crossings).toEqual([[[37.55, 126.97], [37.551, 126.972]]]);
  });
  it('rejects failures and paths for some other pair', () => {
    expect(readWalk({ hasPathResult: false, errorCode: '414' }, from, to)).toEqual({ ok: false, code: '414' });
    expect(readWalk(ok, [37.6, 127.0], to)).toEqual({ ok: false, code: 'mismatch' });
    expect(readWalk(undefined, from, to).ok).toBe(false);
  });
});

describe('handleWalk', () => {
  const env = { ODSAY_API_KEY: 'k/1' };
  const req = (loc: string) => new Request(`https://te-um.netlify.app/api/walk?loc=${loc}`, { headers: { 'sec-fetch-site': 'same-origin' } });

  it('sends lng,lat pairs with 6 decimals in one call and keeps input order', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response(JSON.stringify({ result: { path: [ok, { hasPathResult: false }] } })))) as unknown as typeof fetch;
    const r = await handleWalk(req('126.97,37.55,126.972,37.551@127,37.5,127.001,37.501'), env, upstream);
    expect(decodeURIComponent(called)).toContain('loc=126.970000,37.550000,126.972000,37.551000@127.000000,37.500000,127.001000,37.501000');
    expect(called).toContain('apiKey=k%2F1&opt=reco');
    const body = (await r.json()) as { paths: { ok: boolean }[] };
    expect(body.paths.map((p) => p.ok)).toEqual([true, false]);
  });
  it('reports ODsay errors and validates input', async () => {
    const denied = (async () => new Response(JSON.stringify({ error: [{ code: '500', message: '[ApiKeyAuthFailed]' }] }))) as unknown as typeof fetch;
    const r = await handleWalk(req('126.97,37.55,126.972,37.551'), env, denied);
    expect(((await r.json()) as { upstreamError: string }).upstreamError).toMatch(/ApiKeyAuthFailed/);
    expect((await handleWalk(req('1,2,3,4'), env)).status).toBe(400);
    expect(parsePairs(Array(6).fill('126.97,37.55,126.972,37.551').join('@'))).toBeNull();
  });
});
