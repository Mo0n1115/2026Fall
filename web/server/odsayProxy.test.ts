import { beforeEach, describe, expect, it } from 'vitest';
import { clearCache, handleRoute } from './odsayProxy';

const env = { ODSAY_API_KEY: 'SECRET/KEY+1' };
const req = (path: string, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) =>
  new Request(`https://teum.netlify.app${path}`, { headers });
const ok = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

describe('handleRoute', () => {
  beforeEach(clearCache);

  it('rejects cross-site callers, missing key and bad coordinates', async () => {
    expect((await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), env)).status).toBe(403);
    expect((await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51'), {})).status).toBe(500);
    expect((await handleRoute(req('/api/route?sx=0&sy=0&ex=127.1&ey=37.51'), env)).status).toBe(400);
    expect((await handleRoute(req('/api/route?sx=&sy=37.5&ex=127.1&ey=37.51'), env)).status).toBe(400);
  });

  it('refuses typed-in URLs (ODsay calls are billed) and other sites', async () => {
    const typed = await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51', { 'sec-fetch-site': 'none' }), env, ok({ result: { path: [] } }));
    expect(typed.status).toBe(403);
    const sameSite = await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51', { 'sec-fetch-site': 'same-site' }), env);
    expect(sameSite.status).toBe(403);
  });

  it('knows an old Safari, which says only where it comes from', async () => {
    const from = async (referer: string) => (await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51', { referer }), env, ok({ result: { path: [] } }))).status;
    const self = new URL(req('/').url).origin;
    expect(await from(`${self}/`)).toBe(200);
    expect(await from('https://evil.example/')).toBe(403);
    expect(await from(`${self}.evil.example/`)).toBe(403);
    expect(await from('x')).toBe(403);
  });

  it('allows the local dev server origin', async () => {
    const r = await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51', { origin: 'http://localhost:5173' }), env, ok({ result: { path: [] } }));
    expect(r.status).toBe(200);
  });

  it('calls ODsay with the encoded key and the site as referer, and hides the key', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const upstream = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ result: { path: [], echo: 'SECRET/KEY+1' } }));
    }) as unknown as typeof fetch;
    const r = await handleRoute(req('/api/route?sx=126.97071&sy=37.55471&ex=127.1001&ey=37.5133'), env, upstream);
    const text = await r.text();
    expect(text).not.toContain('SECRET');
    expect(calls[0]!.url).toMatch(/apiKey=SECRET%2FKEY%2B1/);
    expect(calls[0]!.url).toMatch(/SX=126.9707&SY=37.5547/);
    expect((calls[0]!.init!.headers as Record<string, string>).Referer).toBe('https://teum.netlify.app/');
  });

  it('does not reuse responses unless caching is enabled', async () => {
    let n = 0;
    const upstream = (async () => (n++, new Response('{"result":{"path":[]}}'))) as unknown as typeof fetch;
    const path = '/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51';
    await handleRoute(req(path), env, upstream);
    await handleRoute(req(path), env, upstream);
    expect(n).toBe(2);
    const cached = { ...env, ODSAY_CACHE_SECONDS: '600' };
    await handleRoute(req(path), cached, upstream);
    const r = await handleRoute(req(path), cached, upstream);
    expect(n).toBe(3);
    expect(((await r.json()) as { cached?: boolean }).cached).toBe(true);
  });

  it('passes ODsay errors through and reports unreachable upstreams', async () => {
    const r = await handleRoute(req('/api/route?sx=126.9&sy=37.5&ex=126.901&ey=37.501'), env, ok({ error: { code: '-98', msg: '700m' } }));
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('-98');
    const down = (async () => {
      throw new Error('down');
    }) as unknown as typeof fetch;
    expect((await handleRoute(req('/api/route?sx=127&sy=37.5&ex=127.1&ey=37.51'), env, down)).status).toBe(502);
  });
});
