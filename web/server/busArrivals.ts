/**
 * Seoul bus arrivals by stop (서울특별시_정류소정보조회 서비스, getStationByUid), relayed server-side.
 * Fields per the official guide (2025-09-24): busRouteId, busRouteAbrv, rtNm, adirection, nxtStn,
 * arrmsg1/2, traTime1/2 (seconds), isLast1/2, isFullFlag1/2, congestion1/2 (3 여유 4 보통 5 혼잡),
 * rerdieDiv1/2 (1 잔여좌석 2 재차인원 4 혼잡도), remndrNmpr1/2, vehId1/2.
 * Header codes: 0 정상, 3 정류소 없음, 8 운행 종료, … Only Seoul stops are covered;
 * `?stationId=` asks for a stop in Gyeonggi or Incheon instead (regionBus.ts).
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import { regionArrivals } from './regionBus.js';

export interface BusEnv extends ProxyEnv {
  DATA_GO_KR_API_KEY?: string;
}

export interface BusVehicle {
  /** Bus id, to ask where it is after boarding. */
  vehId?: string;
  seconds: number | null;
  message: string;
  /** 1 여유, 2 보통, 3 혼잡 (mapped from 3/4/5); null when not provided. */
  crowd: 1 | 2 | 3 | null;
  /** Remaining seats, only when the route reports seats (rerdieDiv = 1). */
  seats: number | null;
  full: boolean;
  last: boolean;
  /** busType 1: a low-floor bus. */
  lowFloor?: boolean;
}

export interface BusRouteArrival {
  routeId: string;
  routeName: string;
  /** 간선, 지선 … from routeType; null when unknown. */
  kind: string | null;
  direction: string;
  nextStop: string;
  /** Position of this stop in the route's stop order, when given. */
  stopOrder: number | null;
  vehicles: BusVehicle[];
  /** Today's first and last departure ("HH:MM") and interval in minutes, when given. */
  first: string | null;
  last: string | null;
  interval: number | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** firstTm / lastTm come as "0410" or a full timestamp. */
export function clock(v: unknown): string | null {
  const s = str(v);
  const m = s.length >= 12 ? s.slice(8, 12) : s.length === 4 ? s : '';
  return /^\d{4}$/.test(m) && m !== '0000' ? `${m.slice(0, 2)}:${m.slice(2)}` : null;
}
/** routeType codes of the official guide. */
const KIND: Record<string, string> = { '1': '공항', '2': '마을', '3': '간선', '4': '지선', '5': '순환', '6': '광역', '7': '인천', '8': '경기' };
const CROWD: Record<string, 1 | 2 | 3> = { '3': 1, '4': 2, '5': 3 };

function vehicle(r: Record<string, unknown>, n: 1 | 2): BusVehicle | null {
  const message = str(r[`arrmsg${n}`]);
  const vehId = str(r[`vehId${n}`]);
  if (!message && !vehId) return null;
  const secs = Number(str(r[`traTime${n}`]));
  const seatsReported = str(r[`rerdieDiv${n}`]) === '1';
  const seats = Number(str(r[`remndrNmpr${n}`]));
  return {
    ...(/^[1-9]\d{4,11}$/.test(vehId) ? { vehId } : {}),
    seconds: Number.isFinite(secs) && secs > 0 && !/운행종료|출발대기/.test(message) ? secs : null,
    message,
    crowd: CROWD[str(r[`congestion${n}`])] ?? null,
    seats: seatsReported && Number.isFinite(seats) && seats >= 0 ? seats : null,
    full: str(r[`isFullFlag${n}`]) === '1',
    last: str(r[`isLast${n}`]) === '1',
    ...(str(r[`busType${n}`]) === '1' ? { lowFloor: true } : {}),
  };
}

export function normalizeBus(body: unknown): { routes: BusRouteArrival[]; error?: string } {
  const b = (body ?? {}) as { msgHeader?: { headerCd?: unknown; headerMsg?: unknown }; msgBody?: { itemList?: unknown } };
  const code = str(b.msgHeader?.headerCd);
  const list = b.msgBody?.itemList;
  const rows = (Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : []) as Record<string, unknown>[];
  if (code && code !== '0' && !rows.length) return { routes: [], error: `${code} ${str(b.msgHeader?.headerMsg)}`.trim() };
  return {
    routes: rows.map((r) => ({
      routeId: str(r.busRouteId),
      routeName: str(r.busRouteAbrv) || str(r.rtNm),
      // Seoul's night routes are numbered N13, N16 …
      kind: KIND[str(r.routeType)] ?? (/^N\d/.test(str(r.busRouteAbrv) || str(r.rtNm)) ? '심야' : null),
      direction: str(r.adirection),
      nextStop: str(r.nxtStn),
      stopOrder: Number(str(r.staOrd)) > 0 ? Number(str(r.staOrd)) : null,
      vehicles: [vehicle(r, 1), vehicle(r, 2)].filter((v): v is BusVehicle => !!v),
      first: clock(r.firstTm),
      last: clock(r.lastTm),
      interval: Number(str(r.term)) > 0 ? Number(str(r.term)) : null,
    })),
  };
}

const UPSTREAM = 'http://ws.bus.go.kr/api/rest/stationinfo/getStationByUid';

/** Buses on their way to a Seoul stop; `down` when the source could not be reached. */
export async function stopArrivals(arsId: string, key: string, upstreamFetch: typeof fetch): Promise<{ routes: BusRouteArrival[]; error?: string; down?: true }> {
  try {
    // The decoding (plain) key from data.go.kr; encode it here exactly once.
    const res = await upstreamFetch(`${UPSTREAM}?serviceKey=${encodeURIComponent(key)}&arsId=${arsId}&resultType=json`);
    const text = (await res.text()).split(key).join('***');
    try {
      return normalizeBus(JSON.parse(text));
    } catch {
      // data.go.kr gateway errors (e.g. unregistered key) come back as XML.
      return { routes: [], error: text.match(/<returnAuthMsg>([^<]+)</)?.[1] ?? text.match(/<errMsg>([^<]+)</)?.[1] ?? 'upstream-not-json' };
    }
  } catch {
    return { routes: [], down: true };
  }
}

export async function handleBusArrivals(request: Request, env: BusEnv, upstreamFetch: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.DATA_GO_KR_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const stationId = new URL(request.url).searchParams.get('stationId');
  if (stationId !== null) {
    if (!/^[23]\d{8}$/.test(stationId)) return json({ error: 'bad-stationId' }, 400);
    try {
      const { routes, error } = await regionArrivals(stationId, key, upstreamFetch);
      return json({ stationId, observedAt: Date.now(), routes, ...(error ? { upstreamError: error } : {}) });
    } catch {
      return json({ error: 'upstream-unreachable' }, 502);
    }
  }
  const arsId = (new URL(request.url).searchParams.get('arsId') ?? '').replace(/\D/g, '');
  if (!/^\d{5}$/.test(arsId)) return json({ error: 'bad-arsId' }, 400);

  const { routes, error, down } = await stopArrivals(arsId, key, upstreamFetch);
  if (down) return json({ error: 'upstream-unreachable' }, 502);
  return json({ arsId, observedAt: Date.now(), routes, ...(error ? { upstreamError: error } : {}) });
}
