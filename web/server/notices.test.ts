import { describe, expect, it } from 'vitest';
import { handleNotices } from './notices';

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const rows = [{ id: 1, title: '점검', body: '가\n나', icon: 'alert' }];
const ask = async (f: () => Promise<Response>, { e = env as object, site = 'same-origin', method = 'GET' } = {}) => {
  const urls: string[] = [];
  const res = await handleNotices(new Request('https://x.test/api/notices', { method, headers: { 'sec-fetch-site': site } }), e, (async (u: string) => (urls.push(u), f())) as unknown as typeof fetch);
  return { status: res.status, cdn: res.headers.get('Netlify-CDN-Cache-Control'), body: await res.json(), urls };
};

describe('handleNotices', () => {
  it('returns the visible rows and lets the edge keep them for a minute', async () => {
    const r = await ask(async () => Response.json(rows));
    expect(r).toMatchObject({ status: 200, body: { notices: rows } });
    expect(r.cdn).toContain('max-age=60');
    expect(r.urls[0]).toContain('visible=is.true');
  });
  it('never lets the edge keep a failure or a refusal', async () => {
    const all = [
      await ask(async () => new Response('', { status: 404 })),
      await ask(async () => Promise.reject(new Error('down'))),
      await ask(async () => Response.json(rows), { e: {} }),
      await ask(async () => Response.json(rows), { site: 'cross-site' }),
      await ask(async () => Response.json(rows), { method: 'POST' }),
    ];
    expect(all.map((r) => [r.status, r.cdn])).toEqual([[502, null], [502, null], [503, null], [403, null], [405, null]]);
  });
});
