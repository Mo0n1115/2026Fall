/**
 * Seoul's bus service (ws.bus.go.kr), asked in one place. Each function runs on machines of its own, and now
 * and then one of them cannot connect there while others can; asking again from the same one does not help.
 * So when the connection fails, the question goes once through /api/seoul-bus, which runs elsewhere.
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import { SITE } from './mail.js';

const BASE = 'http://ws.bus.go.kr/api/rest/';
const OPS = {
  station: { path: 'stationinfo/getStationByUid', param: 'arsId', id: /^\d{5}$/ },
  bus: { path: 'buspos/getBusPosByVehId', param: 'vehId', id: /^\d{5,12}$/ },
  route: { path: 'buspos/getBusPosByRtid', param: 'busRouteId', id: /^\d{6,12}$/ },
} as const;
export type SeoulBusOp = keyof typeof OPS;

const DIRECT_MS = 4000;
const RELAY_MS = 6000;

const mask = (text: string, key: string) => text.split(key).join('***').split(encodeURIComponent(key)).join('***');

/** The answer as text, without the key; throws when there was no connection. */
async function direct(op: SeoulBusOp, id: string, key: string, f: typeof fetch): Promise<Response> {
  const { path, param } = OPS[op];
  try {
    // The decoding (plain) key from data.go.kr; encode it here exactly once.
    const res = await f(`${BASE}${path}?serviceKey=${encodeURIComponent(key)}&${param}=${id}&resultType=json`, { signal: AbortSignal.timeout(DIRECT_MS) });
    return new Response(mask(await res.text(), key), { status: res.status });
  } catch (e) {
    // The kind only: the address holds the key.
    const { name, cause } = e as { name?: string; cause?: { code?: string } };
    console.warn(`seoul bus not reached: ${cause?.code ?? name ?? 'error'}`);
    throw new Error('unreachable');
  }
}

/** Asks Seoul, and once more through the other function when it cannot be reached; throws when neither can. */
export async function seoulBus(op: SeoulBusOp, id: string, key: string, f: typeof fetch): Promise<Response> {
  try {
    return await direct(op, id, key, f);
  } catch {
    const res = await f(`${SITE}/api/seoul-bus?op=${op}&id=${id}`, { headers: { Origin: SITE }, signal: AbortSignal.timeout(RELAY_MS) });
    if (!res.ok) throw new Error('unreachable');
    return res;
  }
}

/** `?op=station|bus|route&id=<number>`: one question to Seoul, never passed on again. */
export async function handleSeoulBus(request: Request, env: ProxyEnv & { DATA_GO_KR_API_KEY?: string }, f: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.DATA_GO_KR_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const q = new URL(request.url).searchParams;
  const op = q.get('op') ?? '', id = q.get('id') ?? '';
  if (!Object.hasOwn(OPS, op) || !OPS[op as SeoulBusOp].id.test(id)) return json({ error: 'bad-query' }, 400);
  try {
    const res = await direct(op as SeoulBusOp, id, key, f);
    return new Response(await res.text(), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
}
