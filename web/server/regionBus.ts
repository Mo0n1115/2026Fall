/**
 * Bus arrivals at stops in Gyeonggi and Incheon, in the shape of the Seoul answer (busArrivals.ts).
 * Gyeonggi: 경기도_버스도착정보 조회 v2 (data.go.kr 15080346), getBusArrivalListv2, JSON.
 * Incheon: 인천광역시_도착정보 조회 (data.go.kr 15059084), getAllRouteBusArrivalList, XML only, one
 * row per bus and no route number: the client knows the numbers from the route search.
 * Vehicle ids are left out on purpose: the position service (/api/buspos) only knows Seoul's.
 *
 * Stop ids are ODsay's startLocalStationID, 9 digits: Gyeonggi 2…, Incheon 3…. Incheon itself starts
 * its ids with 1 (165000292 is ODsay's 365000292), which is also how Seoul's begin.
 */
import type { BusRouteArrival, BusVehicle } from './busArrivals.js';

const GYEONGGI = 'https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2';
const INCHEON = 'https://apis.data.go.kr/6280000/busArrivalService/getAllRouteBusArrivalList';

type Row = Record<string, unknown>;
type Result = { routes: BusRouteArrival[]; error?: string };

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
/** Missing values come as "": those must not become 0. */
const num = (v: unknown) => (/^-?\d+$/.test(str(v)) ? Number(str(v)) : null);
const seatsOf = (v: number | null) => (v !== null && v >= 0 && v < 255 ? v : null);
const away = (stops: number | null) => (stops !== null && stops > 0 ? `${stops}번째 전` : '');

/** Route types that report seats, and those that report crowding, per the official guide. */
const WITH_SEATS = new Set(['11', '12', '14', '16', '17', '21', '22']);
const WITH_CROWDING = new Set(['13', '15', '23']);
const KIND: Record<string, string> = { '11': '광역', '14': '광역', '16': '광역', '17': '광역', '21': '광역', '30': '마을', '51': '공항', '52': '공항', '53': '공항' };

function gyeonggiVehicle(r: Row, n: 1 | 2): BusVehicle | null {
  const minutes = num(r[`predictTime${n}`]);
  const seconds = num(r[`predictTimeSec${n}`]) ?? (minutes === null ? null : minutes * 60);
  if (seconds === null && !str(r[`plateNo${n}`])) return null;
  const type = str(r.routeTypeCd);
  const crowd = num(r[`crowded${n}`]);
  return {
    seconds: seconds !== null && seconds > 0 ? seconds : null,
    message: seconds === 0 ? '곧 도착' : away(num(r[`locationNo${n}`])),
    // 4 is 매우혼잡.
    crowd: WITH_CROWDING.has(type) && crowd !== null && crowd >= 1 && crowd <= 4 ? (Math.min(crowd, 3) as 1 | 2 | 3) : null,
    seats: WITH_SEATS.has(type) ? seatsOf(num(r[`remainSeatCnt${n}`])) : null,
    full: false,
    last: false,
    ...(str(r[`lowPlate${n}`]) === '1' ? { lowFloor: true } : {}),
  };
}

export function normalizeGyeonggi(body: unknown): Result {
  const res = ((body as Row)?.response ?? body ?? {}) as { msgHeader?: Row; msgBody?: { busArrivalList?: unknown } };
  const list = res.msgBody?.busArrivalList;
  const rows = (Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : []) as Row[];
  const code = str(res.msgHeader?.resultCode);
  // 4 is "no result": nothing is on its way.
  if (!rows.length) return code === '0' || code === '4' ? { routes: [] } : { routes: [], error: `${code || 'no-header'} ${str(res.msgHeader?.resultMessage)}`.trim() };
  return {
    routes: rows.map((r) => {
      const vehicles = [gyeonggiVehicle(r, 1), gyeonggiVehicle(r, 2)].filter((v): v is BusVehicle => !!v);
      const over: BusVehicle = { seconds: null, message: '운행종료', crowd: null, seats: null, full: false, last: false };
      return {
        routeId: str(r.routeId),
        routeName: str(r.routeName),
        kind: KIND[str(r.routeTypeCd)] ?? null,
        direction: str(r.routeDestName),
        nextStop: '',
        stopOrder: num(r.staOrder),
        vehicles: !vehicles.length && str(r.flag) === 'STOP' ? [over] : vehicles,
        first: null,
        last: null,
        interval: null,
      };
    }),
  };
}

/** Incheon's own ids start with 1; ODsay's with 3. */
const toIncheon = (id: string) => id.replace(/^3(?=\d{8}$)/, '1');
const fromIncheon = (id: string) => id.replace(/^1(?=6\d{7}$)/, '3');

export function normalizeIncheon(xml: string): Result {
  const tag = (s: string, name: string) => s.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1]?.trim() ?? '';
  const items = [...xml.matchAll(/<itemList>([\s\S]*?)<\/itemList>/g)].map((m) => m[1]!);
  const code = tag(xml, 'resultCode');
  if (!items.length && num(code) !== 0) {
    const reason = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg') || tag(xml, 'resultMsg');
    return { routes: [], error: `${code} ${reason}`.trim() || 'upstream-not-xml' };
  }
  const routes = new Map<string, BusRouteArrival>();
  for (const it of items) {
    const routeId = fromIncheon(tag(it, 'ROUTEID'));
    if (!routeId) continue;
    const route: BusRouteArrival = routes.get(routeId) ?? { routeId, routeName: '', kind: null, direction: '', nextStop: '', stopOrder: null, vehicles: [], first: null, last: null, interval: null };
    const seconds = num(tag(it, 'ARRIVALESTIMATETIME'));
    const crowd = num(tag(it, 'CONGESTION'));
    route.vehicles.push({
      seconds: seconds !== null && seconds > 0 ? seconds : null,
      message: seconds === 0 ? '곧 도착' : away(num(tag(it, 'REST_STOP_COUNT'))),
      crowd: crowd === 1 || crowd === 2 || crowd === 3 ? crowd : null,
      seats: seatsOf(num(tag(it, 'REMAIND_SEAT'))),
      full: false,
      last: tag(it, 'LASTBUSYN') === '1',
      ...(tag(it, 'LOW_TP_CD') === '1' ? { lowFloor: true } : {}),
    });
    routes.set(routeId, route);
  }
  return { routes: [...routes.values()] };
}

/** Arrivals at a Gyeonggi (2…) or Incheon (3…) stop. */
export async function regionArrivals(stationId: string, key: string, upstream: typeof fetch): Promise<Result> {
  const k = encodeURIComponent(key);
  const incheon = stationId.startsWith('3');
  const url = incheon ? `${INCHEON}?serviceKey=${k}&bstopId=${toIncheon(stationId)}&numOfRows=100&pageNo=1` : `${GYEONGGI}?serviceKey=${k}&stationId=${stationId}&format=json`;
  const res = await upstream(url);
  const text = (await res.text()).split(key).join('***').split(k).join('***');
  if (incheon) return normalizeIncheon(text);
  try {
    return normalizeGyeonggi(JSON.parse(text));
  } catch {
    // Gateway errors (service not applied for, unknown key) come as XML or plain text.
    const reason = text.match(/<returnAuthMsg>([^<]+)</)?.[1] ?? text.match(/<errMsg>([^<]+)</)?.[1] ?? text.slice(0, 80);
    return { routes: [], error: `HTTP ${res.status} ${reason}`.trim() };
  }
}
