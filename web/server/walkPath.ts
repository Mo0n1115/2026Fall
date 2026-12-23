/**
 * Walking geometry from ODsay searchWalkPathV2 (도보 길찾기), relayed server-side.
 * Per the official guide: GET opt=reco&loc=sx,sy,ex,ey@… ; result.path[] with hasPathResult and
 * recommend.{summary, routes[].{facility, coordinate}}; facility 1 = 횡단보도.
 * Coordinates keep 6 decimals: rounding more could put a point on the wrong side of a road.
 */
import { distanceM } from '../src/domain/geo.js';
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';

const ODSAY_WALK = 'https://api.odsay.com/v1/api/searchWalkPathV2';
const MAX_PAIRS = 5;
const CROSSWALK = 1;

type LatLng = [number, number];
export type WalkResult = { ok: true; points: LatLng[]; crossings: LatLng[][] } | { ok: false; code?: string };

const rec = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);

function point(v: unknown): LatLng | null {
  const p = rec(v);
  const lng = Number(p.x), lat = Number(p.y);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat > 33 && lat < 39 && lng > 124 && lng < 132 ? [lat, lng] : null;
}

/** One requested pair → geometry. Rejects a path that does not start and end near what was asked. */
export function readWalk(raw: unknown, from: LatLng, to: LatLng): WalkResult {
  const path = rec(raw);
  if (path.hasPathResult !== true && path.hasPathResult !== 'true') return { ok: false, code: String(path.errorCode ?? '') || undefined };
  const points: LatLng[] = [];
  const crossings: LatLng[][] = [];
  for (const segment of list(rec(path.recommend).routes)) {
    const s = rec(segment);
    const coords = list(s.coordinate).map(point).filter((p): p is LatLng => !!p);
    // A one-point crosswalk segment is joined to the previous point so it can be drawn.
    const before = points.at(-1);
    for (const c of coords) {
      const last = points.at(-1);
      if (!last || last[0] !== c[0] || last[1] !== c[1]) points.push(c);
    }
    if (Number(s.facility) === CROSSWALK && coords.length) crossings.push(coords.length === 1 && before ? [before, coords[0]!] : coords);
  }
  if (points.length < 2) return { ok: false };
  if (distanceM(points[0]!, from) > 200 || distanceM(points.at(-1)!, to) > 200) return { ok: false, code: 'mismatch' };
  return { ok: true, points, crossings };
}

/** "sx,sy,ex,ey@…" → pairs, or null when anything is invalid. */
export function parsePairs(loc: string): { from: LatLng; to: LatLng }[] | null {
  const parts = loc.split('@');
  if (!loc || parts.length > MAX_PAIRS) return null;
  const pairs = parts.map((p) => {
    const n = p.split(',').map(Number);
    if (n.length !== 4) return null;
    const from = point({ x: n[0], y: n[1] });
    const to = point({ x: n[2], y: n[3] });
    return from && to ? { from, to } : null;
  });
  return pairs.every(Boolean) ? (pairs as { from: LatLng; to: LatLng }[]) : null;
}

export async function handleWalk(request: Request, env: ProxyEnv, f: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.ODSAY_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const pairs = parsePairs(new URL(request.url).searchParams.get('loc') ?? '');
  if (!pairs) return json({ error: 'bad-coordinates' }, 400);

  const loc = pairs.map((p) => [p.from[1], p.from[0], p.to[1], p.to[0]].map((v) => v.toFixed(6)).join(',')).join('@');
  const referer = env.ODSAY_REFERER || `${new URL(request.url).origin}/`;
  let body: Record<string, unknown>;
  try {
    const res = await f(`${ODSAY_WALK}?apiKey=${encodeURIComponent(key)}&opt=reco&loc=${encodeURIComponent(loc)}`, {
      headers: { Referer: referer, Origin: new URL(referer).origin },
    });
    const text = (await res.text()).split(key).join('***');
    try {
      body = rec(JSON.parse(text));
    } catch {
      return json({ paths: [], upstreamError: `not-json (HTTP ${res.status})` });
    }
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
  if (body.error) {
    const e = rec(list(body.error)[0]);
    return json({ paths: [], upstreamError: `${String(e.code ?? '')} ${String(e.msg ?? e.message ?? '')}`.trim() });
  }
  const results = list(rec(body.result).path);
  // ?debug=1: the first raw path (truncated), to check the live response shape with a single call.
  const raw = new URL(request.url).searchParams.get('debug') === '1' ? JSON.stringify(results[0] ?? body).slice(0, 1500) : undefined;
  return json({ paths: pairs.map((p, i) => readWalk(results[i], p.from, p.to)), ...(raw ? { raw } : {}) });
}
