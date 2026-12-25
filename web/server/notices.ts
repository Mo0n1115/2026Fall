import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import type { StoreEnv } from './store.js';

const MOST = 5;

/** GET /api/notices: the visible rows of the `notices` table, which is edited in the Supabase table editor. */
export async function handleNotices(request: Request, env: ProxyEnv & StoreEnv, f: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !secret || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) return json({ error: 'not-configured' }, 503);
  try {
    const res = await f(`${url}/rest/v1/notices?visible=is.true&select=id,title,body,icon&order=position.asc,id.desc&limit=${MOST}`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return json({ error: 'database' }, 502);
    const out = json({ notices: await res.json() });
    // The same for everyone: kept for a minute at the edge, so most visits reach neither function nor database.
    out.headers.set('Netlify-CDN-Cache-Control', 'public, durable, max-age=60');
    out.headers.set('Netlify-Vary', 'query=none');
    return out;
  } catch {
    return json({ error: 'database' }, 502);
  }
}
