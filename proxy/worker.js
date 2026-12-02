/**
 * 틈 transit proxy — Cloudflare Worker.
 *
 * Keeps the ODsay API key out of the browser, the repository and CI logs.
 *   GET /route?sx=<lng>&sy=<lat>&ex=<lng>&ey=<lat>  → ODsay searchPubTransPathT result
 *   GET /health                                      → { ok, hasKey }
 *
 * Configuration (Cloudflare dashboard → Worker → Settings → Variables and Secrets):
 *   ODSAY_API_KEY    (Secret)    ODsay key issued for the URI platform
 *   ALLOWED_ORIGINS  (Text, opt) comma-separated, default below
 *   ODSAY_REFERER    (Text, opt) domain registered for the key, default below
 */

const DEFAULT_ORIGINS = 'https://mo0n1115.github.io,http://localhost:5173,http://localhost:4173';
const DEFAULT_REFERER = 'https://mo0n1115.github.io/';
const ODSAY = 'https://api.odsay.com/v1/api/searchPubTransPathT';
const CACHE_MS = 10 * 60 * 1000; // identical searches within 10 minutes reuse one ODsay call
const MAX_CACHE = 200;

const cache = new Map(); // per-isolate, best effort

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(origin ? cors(origin) : {}) },
  });
}

/** Parse a coordinate, rounded to ~10 m so nearby repeats share a cache entry. Korea only. */
function coord(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n * 1e4) / 1e4;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim());
    const okOrigin = origin && allowed.includes(origin) ? origin : null;

    if (request.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: okOrigin ? cors(okOrigin) : {} });
    if (request.method !== 'GET') return json({ error: 'method' }, 405, okOrigin);

    if (url.pathname === '/health') return json({ ok: true, hasKey: Boolean(env.ODSAY_API_KEY) }, 200, okOrigin);
    if (url.pathname !== '/route') return json({ error: 'not-found' }, 404, okOrigin);

    // Only the 틈 site may spend the daily quota. (Origin can be forged by non-browsers;
    // the cache below limits how fast repeated requests can drain it.)
    if (!okOrigin) return json({ error: 'origin-not-allowed' }, 403, null);
    if (!env.ODSAY_API_KEY) return json({ error: 'server-missing-key' }, 500, okOrigin);

    const sx = coord(url.searchParams.get('sx'), 124, 132);
    const sy = coord(url.searchParams.get('sy'), 33, 39);
    const ex = coord(url.searchParams.get('ex'), 124, 132);
    const ey = coord(url.searchParams.get('ey'), 33, 39);
    if ([sx, sy, ex, ey].includes(null)) return json({ error: 'bad-coordinates' }, 400, okOrigin);

    const key = `${sx},${sy},${ex},${ey}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return json({ ...hit.body, cached: true }, 200, okOrigin);

    const upstream = `${ODSAY}?SX=${sx}&SY=${sy}&EX=${ex}&EY=${ey}&apiKey=${encodeURIComponent(env.ODSAY_API_KEY)}`;
    let body;
    try {
      const referer = env.ODSAY_REFERER || DEFAULT_REFERER;
      const res = await fetch(upstream, { headers: { Referer: referer, Origin: new URL(referer).origin } });
      const text = await res.text();
      body = JSON.parse(text);
      if (!res.ok && !body.error) body = { error: { code: String(res.status), msg: 'upstream-http-error' } };
    } catch {
      return json({ error: 'upstream-unreachable' }, 502, okOrigin);
    }

    // Never echo anything that could contain the key.
    const safe = JSON.parse(JSON.stringify(body).split(env.ODSAY_API_KEY).join('***'));
    if (safe.result) {
      if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
      cache.set(key, { at: Date.now(), body: safe });
    }
    return json(safe, 200, okOrigin);
  },
};
