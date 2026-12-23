/**
 * Track and road geometry from ODsay loadLane (노선 그래픽 데이터 검색), relayed server-side.
 * Per the official guide: mapObject = "BaseX:BaseY@ID:Class:StartIdx:EndIdx@…" (the segments of a
 * route result's info.mapObj, with a 0:0 base); result.lane[].section[].graphPos[{x,y}].
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';

const ODSAY_LANE = 'https://api.odsay.com/v1/api/loadLane';
const MAX_SEGMENTS = 24;
/** ID:Class(1 bus, 2 subway):start:end — whole lines (-1) are not allowed. */
const SEGMENT = /^\d{1,7}:[12]:\d{1,4}:\d{1,4}$/;

type LatLng = [number, number];

const rec = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : []);
const round = (v: number) => Math.round(v * 1e5) / 1e5;

/** One lane → its sections as point lists (disconnected pieces stay separate). */
export function readLane(lane: unknown): LatLng[][] {
  return list(rec(lane).section).flatMap((section) => {
    const points = list(rec(section).graphPos).flatMap((p): LatLng[] => {
      const lng = Number(rec(p).x), lat = Number(rec(p).y);
      return lat > 33 && lat < 39 && lng > 124 && lng < 132 ? [[round(lat), round(lng)]] : [];
    });
    return points.length > 1 ? [points] : [];
  });
}

export async function handleLane(request: Request, env: ProxyEnv, f: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.ODSAY_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const q = new URL(request.url).searchParams;
  const segments = (q.get('obj') ?? '').split('@').filter(Boolean);
  if (!segments.length || segments.length > MAX_SEGMENTS || !segments.every((s) => SEGMENT.test(s))) return json({ error: 'bad-segments' }, 400);

  const referer = env.ODSAY_REFERER || `${new URL(request.url).origin}/`;
  let body: Record<string, unknown>;
  try {
    const res = await f(`${ODSAY_LANE}?apiKey=${encodeURIComponent(key)}&mapObject=${encodeURIComponent(['0:0', ...segments].join('@'))}`, {
      headers: { Referer: referer, Origin: new URL(referer).origin },
    });
    const text = (await res.text()).split(key).join('***');
    try {
      body = rec(JSON.parse(text));
    } catch {
      return json({ lanes: [], upstreamError: `not-json (HTTP ${res.status})` });
    }
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
  if (body.error) {
    const e = rec(list(body.error)[0]);
    return json({ lanes: [], upstreamError: `${String(e.code ?? '')} ${String(e.msg ?? e.message ?? '')}`.trim() });
  }
  const lanes = list(rec(body.result).lane);
  // ?debug=1: the start of the raw first lane, to check the live response shape with a single call.
  const raw = q.get('debug') === '1' ? JSON.stringify(lanes[0] ?? body).slice(0, 800) : undefined;
  return json({ lanes: lanes.map(readLane), ...(raw ? { raw } : {}) });
}
