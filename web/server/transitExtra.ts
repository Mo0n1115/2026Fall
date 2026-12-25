/**
 * Station timetables (TAGO) and one bus's position (Seoul). Both use DATA_GO_KR_API_KEY, which
 * stays on the server. Only fixed operations are called; nothing from the URL chooses a path.
 */
import { normalizeBus, type BusEnv } from './busArrivals.js';
import { isAllowedCaller, json } from './odsayProxy.js';
import { readPage } from './signals.js';
import { stored, type Row, type StoreEnv } from './store.js';

const TAGO = 'https://apis.data.go.kr/1613000/SubwayInfo';
const EXITS = 'https://apis.data.go.kr/B553766/inout/getFstExit';
const BUS_POS = 'http://ws.bus.go.kr/api/rest/buspos/getBusPosByVehId';

export interface LastStop { order: number; stopped: boolean }
type Fetched = { rows: Row[]; error?: string };
/** Timetables change a few times a year. */
const MONTH = 30 * 24 * 3600_000;
const DAY = 24 * 3600_000;
const WEEK = 7 * DAY;
const BUS_STOP = 'http://ws.bus.go.kr/api/rest/stationinfo/getStationByUid';
const BUS_ROUTE = 'http://ws.bus.go.kr/api/rest/buspos/getBusPosByRtid';

async function call(url: string, key: string, f: typeof fetch): Promise<{ body?: unknown; error?: string }> {
  try {
    const res = await f(url);
    const text = (await res.text()).split(key).join('***').split(encodeURIComponent(key)).join('***');
    try {
      return { body: JSON.parse(text) };
    } catch {
      // Gateway errors (not yet approved, unknown path) come back as XML or plain text.
      const reason = text.match(/<returnAuthMsg>([^<]+)</)?.[1] ?? text.match(/<errMsg>([^<]+)</)?.[1] ?? text.slice(0, 80);
      return { error: `HTTP ${res.status} ${reason}`.trim() };
    }
  } catch {
    return { error: 'upstream-unreachable' };
  }
}

async function tago(op: string, params: Record<string, string>, key: string, f: typeof fetch): Promise<Fetched> {
  const q = new URLSearchParams({ ...params, pageNo: '1', numOfRows: '1000', _type: 'json' });
  const { body, error } = await call(`${TAGO}/${op}?serviceKey=${encodeURIComponent(key)}&${q}`, key, f);
  if (error) return { rows: [], error };
  const page = readPage(body);
  // TAGO answers "00" for success; readPage only treats codes without rows as errors.
  return { rows: page.rows, ...(page.error && !page.error.startsWith('00') ? { error: page.error } : {}) };
}

export function readBusPos(body: unknown): Fetched {
  const b = body as { msgHeader?: Row; msgBody?: { itemList?: unknown } };
  const list = b?.msgBody?.itemList;
  const rows = (Array.isArray(list) ? list : list ? [list] : []) as Row[];
  const code = String(b?.msgHeader?.headerCd ?? '');
  // 4 is "no result".
  return { rows, ...(code !== '0' && code !== '4' ? { error: `${code} ${String(b?.msgHeader?.headerMsg ?? '')}`.trim() } : {}) };
}

/** The last stop one Seoul bus came to, in its route's order; null when unknown or not from the last minutes. */
export async function lastStop(vehId: string, key: string, now: number, f: typeof fetch): Promise<LastStop | null> {
  const { body } = await call(`${BUS_POS}?serviceKey=${encodeURIComponent(key)}&vehId=${vehId}&resultType=json`, key, f);
  const r = readBusPos(body).rows[0];
  const t = String(r?.dataTm ?? '').match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/);
  const at = t ? Date.parse(`${t[1]}-${t[2]}-${t[3]}T${t[4]}:${t[5]}:${t[6]}+09:00`) : NaN;
  const order = Number(r?.stOrd);
  return order > 0 && now - at < 3 * 60_000 ? { order, stopped: String(r!.stopFlag) === '1' } : null;
}

function guard(request: Request, env: BusEnv): Response | string {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  return env.DATA_GO_KR_API_KEY?.trim() || json({ error: 'server-missing-key' }, 500);
}
const answer = (r: Fetched) => json({ observedAt: Date.now(), rows: r.rows, ...(r.error ? { upstreamError: r.error } : {}) });

/** One station's departures from the stored Seoul Metro timetable, in TAGO's shape; empty when not there. */
async function seoulTimes(env: StoreEnv, line: string, name: string, day: string, dir: string, upstream: typeof fetch) {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !secret) return [];
  const res = await upstream(`${url}/rest/v1/subway_times?line=eq.${line}&station=eq.${encodeURIComponent(name)}&day=eq.${day}&dir=eq.${dir}&select=times`, {
    headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(3000),
  }).catch(() => null);
  const [row] = res?.ok ? ((await res.json()) as { times: string }[]) : [];
  return (row?.times.split(';') ?? []).map((entry) => {
    const [time, end, express] = entry.split(',');
    return { depTime: `${time}00`, endSubwayStationNm: express ? `급행 ${end}` : end };
  });
}

/**
 * `?line=<1-9>&name=<station>&day=&dir=` returns the stored Seoul Metro timetable;
 * `?station=<name>` finds stations; `?stationId=&day=01|02|03&dir=U|D` returns that timetable;
 * `?arsId=<stop number>` returns first and last bus and interval of each route at a stop.
 */
export async function handleTimetable(request: Request, env: BusEnv & StoreEnv, upstream: typeof fetch = fetch): Promise<Response> {
  const key = guard(request, env);
  if (typeof key !== 'string') return key;
  const q = new URL(request.url).searchParams;
  const arsId = q.get('arsId') ?? '';
  if (arsId) {
    if (!/^\d{5}$/.test(arsId)) return json({ error: 'bad-arsId' }, 400);
    const load = async () => {
      const { body, error } = await call(`${BUS_STOP}?serviceKey=${encodeURIComponent(key)}&arsId=${arsId}&resultType=json`, key, upstream);
      const { routes, error: refused } = normalizeBus(body);
      const rows = routes.map(({ routeId, routeName, kind, first, last, interval }) => ({ routeId, routeName, kind, first, last, interval }));
      return { rows, ...(error || refused ? { error: error ?? refused } : {}) };
    };
    return answer(await stored(env, `busstop2:${arsId}`, DAY, load, upstream));
  }
  const line = q.get('line') ?? '';
  if (line) {
    const name = q.get('name') ?? '', d = q.get('day') ?? '', w = q.get('dir') ?? '';
    if (!/^[1-9]$/.test(line) || !/^[가-힣A-Za-z0-9 ·.-]{1,20}$/.test(name) || !/^0[123]$/.test(d) || !/^[UD]$/.test(w)) return json({ error: 'bad-query' }, 400);
    return answer({ rows: await seoulTimes(env, line, name, d, w, upstream) });
  }
  const station = q.get('station') ?? '';
  if (station) {
    if (!/^[가-힣A-Za-z0-9 ()·.-]{1,20}$/.test(station)) return json({ error: 'bad-station' }, 400);
    return answer(await stored(env, `station:${station}`, MONTH, () => tago('GetKwrdFndSubwaySttnList', { subwayStationName: station }, key, upstream), upstream));
  }
  const id = q.get('stationId') ?? '', day = q.get('day') ?? '', dir = q.get('dir') ?? '';
  if (!/^[A-Za-z0-9]{1,16}$/.test(id) || !/^0[123]$/.test(day) || !/^[UD]$/.test(dir)) return json({ error: 'bad-query' }, 400);
  const load = () => tago('GetSubwaySttnAcctoSchdulList', { subwayStationId: id, dailyTypeCode: day, upDownTypeCode: dir }, key, upstream);
  return answer(await stored(env, `times:${id}:${day}:${dir}`, MONTH, load, upstream));
}

/** `?line=<1-8>&station=<name>`: the doors in front of each stair, escalator and lift (서울교통공사_빠른하차정보). */
export async function handleExits(request: Request, env: BusEnv & StoreEnv, upstream: typeof fetch = fetch): Promise<Response> {
  const key = guard(request, env);
  if (typeof key !== 'string') return key;
  const q = new URL(request.url).searchParams;
  const line = q.get('line') ?? '';
  // Searched without a subtitle or the closing 역, which the source may not have; the client compares names.
  const name = (q.get('station') ?? '').replace(/\(.*?\)/g, '').trim().replace(/(.)역$/, '$1');
  if (!/^[1-8]$/.test(line) || !/^[가-힣A-Za-z0-9 ·.-]{1,20}$/.test(name)) return json({ error: 'bad-query' }, 400);
  const load = async (): Promise<Fetched> => {
    const p = new URLSearchParams({ pageNo: '1', numOfRows: '300', dataType: 'JSON', lineNm: `${line}호선`, stnNm: name });
    const { body, error } = await call(`${EXITS}?serviceKey=${encodeURIComponent(key)}&${p}`, key, upstream);
    if (error) return { rows: [], error };
    const page = readPage(body);
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    // 00 is success, 03 no data.
    if (page.error && !/^0?[03]\b/.test(page.error)) return { rows: [], error: page.error };
    return { rows: page.rows.map((r) => ({ station: text(r.stnNm), way: text(r.upbdnbSe), door: text(r.qckgffVhclDoorNo), facility: text(r.plfmCmgFac) })) };
  };
  return answer(await stored(env, `exits:${line}:${name}`, WEEK, load, upstream));
}

/** `?vehId=<id from the arrivals answer>` returns where that bus is; `?routeId=` where all of a route's are. */
export async function handleBusPosition(request: Request, env: BusEnv, upstream: typeof fetch = fetch): Promise<Response> {
  const key = guard(request, env);
  if (typeof key !== 'string') return key;
  const q = new URL(request.url).searchParams;
  const routeId = q.get('routeId') ?? '';
  if (routeId) {
    if (!/^\d{6,12}$/.test(routeId)) return json({ error: 'bad-routeId' }, 400);
    const all = await call(`${BUS_ROUTE}?serviceKey=${encodeURIComponent(key)}&busRouteId=${routeId}&resultType=json`, key, upstream);
    return answer(all.error ? { rows: [], error: all.error } : readBusPos(all.body));
  }
  const vehId = q.get('vehId') ?? '';
  if (!/^\d{5,12}$/.test(vehId)) return json({ error: 'bad-vehId' }, 400);
  const { body, error } = await call(`${BUS_POS}?serviceKey=${encodeURIComponent(key)}&vehId=${vehId}&resultType=json`, key, upstream);
  return answer(error ? { rows: [], error } : readBusPos(body));
}
