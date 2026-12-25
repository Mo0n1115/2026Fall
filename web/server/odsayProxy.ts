/**
 * Server-side ODsay relay used by the Netlify function (netlify/functions/route.mts) and the dev server.
 * The ODsay key lives only in the server environment (ODSAY_API_KEY) and is never sent
 * to the browser or written to the repository.
 */

export interface ProxyEnv {
  ODSAY_API_KEY?: string;
  /** Domain registered for the ODsay URI key, sent as Referer. Defaults to the request's own origin. */
  ODSAY_REFERER?: string;
  /** Extra origins allowed to call the API (comma-separated), e.g. a local dev server. */
  ALLOWED_ORIGINS?: string;
  /** Reuse identical searches for this many seconds. Off by default: ODsay's terms restrict storing responses. */
  ODSAY_CACHE_SECONDS?: string;
}

const ODSAY = 'https://api.odsay.com/v1/api/searchPubTransPathT';
const DEFAULT_ORIGINS = 'http://localhost:5173,http://localhost:4173';
const MAX_CACHE = 200;
const cache = new Map<string, { at: number; body: unknown }>(); // per instance, only if enabled

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/** Parse a coordinate, rounded to ~10 m. Rejects values outside Korea. */
function coord(value: string | null, min: number, max: number): number | null {
  if (value === null || value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n * 1e4) / 1e4;
}

/**
 * Only the 틈 page itself may call: same-origin browser requests or explicitly allowed dev origins,
 * plus a URL typed into the address bar (Sec-Fetch-Site: none) where `typed` is allowed, which is
 * handy for checking free APIs by hand but not for billed ones (ODsay). Other websites' requests are
 * refused. Non-browser clients can forge these headers, so this limits casual abuse only.
 */
export function isAllowedCaller(request: Request, env: ProxyEnv, typed = true): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site === 'same-origin' || (typed && site === 'none')) return true;
  const origin = request.headers.get('origin');
  const self = new URL(request.url).origin;
  const list = [self, ...(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(',').map((s) => s.trim())];
  if (origin) return list.includes(origin);
  // Safari before 16.4 sends neither on a same-origin GET, only where it comes from.
  const from = request.headers.get('referer') ?? '';
  return site === null && URL.canParse(from) && new URL(from).origin === self;
}

export async function handleRoute(request: Request, env: ProxyEnv, upstreamFetch: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.ODSAY_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);

  const q = new URL(request.url).searchParams;
  const sx = coord(q.get('sx'), 124, 132);
  const sy = coord(q.get('sy'), 33, 39);
  const ex = coord(q.get('ex'), 124, 132);
  const ey = coord(q.get('ey'), 33, 39);
  if (sx === null || sy === null || ex === null || ey === null) return json({ error: 'bad-coordinates' }, 400);

  const cacheMs = Math.max(0, Number(env.ODSAY_CACHE_SECONDS) || 0) * 1000;
  const cacheKey = `${sx},${sy},${ex},${ey}`;
  const hit = cacheMs ? cache.get(cacheKey) : undefined;
  if (hit && Date.now() - hit.at < cacheMs) return json({ ...(hit.body as object), cached: true });

  const referer = env.ODSAY_REFERER || `${new URL(request.url).origin}/`;
  let body: unknown;
  try {
    const res = await upstreamFetch(`${ODSAY}?SX=${sx}&SY=${sy}&EX=${ex}&EY=${ey}&apiKey=${encodeURIComponent(key)}`, {
      headers: { Referer: referer, Origin: new URL(referer).origin },
    });
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: { code: String(res.status), msg: 'upstream-not-json' } };
    }
    if (!res.ok && !(body as { error?: unknown }).error) body = { error: { code: String(res.status), msg: 'upstream-http-error' } };
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }

  // Never echo anything that could contain the key.
  const safe = JSON.parse(JSON.stringify(body).split(key).join('***')) as { result?: unknown };
  if (cacheMs && safe.result) {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
    cache.set(cacheKey, { at: Date.now(), body: safe });
  }
  return json(safe);
}

/** For tests. */
export const clearCache = () => cache.clear();
