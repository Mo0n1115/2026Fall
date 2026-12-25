/**
 * Traffic-signal remaining time near a point (행정안전부 한국지역정보개발원 교통안전 신호등 실시간 정보,
 * data.go.kr 15157604), relayed server-side.
 *
 * Per the official spec (apis.data.go.kr/B551982/rti):
 *   GET /crsrd_map_info  intersections: crsrdId, crsrdNm, mapCtptIntLat, mapCtptIntLot (WGS84), daily
 *   GET /tl_drct_info    per intersection, 8 directions (nt et st wt ne se sw nw) × 6 signals
 *                        (Bssg bus, Bcsg bicycle, Ltsg left, Pdsg pedestrian, Stsg straight, Utsg U-turn):
 *                        <dir><sig>RmndCs = remaining time in centiseconds, <dir><sig>SttsNm = SPaT phase state
 *   Query: serviceKey, pageNo, numOfRows, type=json, stdgCd (region code; the only filter).
 *   resultCode K0 = success. Covered regions so far: Seoul (1100000000), Ulsan (3100000000).
 * Seoul signal states come from T-Data (서울교통빅데이터플랫폼) instead, one intersection per call:
 *   GET v2xSignalPhaseTimingFusionCurrentInfo?apikey&type=json&itstId=<id>  → JSON array
 *   <dir>PdsgRmdrCs = remaining time in 1/10 s, <dir>PdsgStatNm = SPaT phase state, regDt = ISO time.
 *   itstId matches the nationwide crsrdId scheme (IDs 1, 20001, 3343, 2100 returned rows on 2026-12-22).
 *   Checked live: regDt + remaining/10 stays constant within a phase; rows lag 3–5 s.
 * Stale states are dropped: a signal that may already have changed must never look current.
 * The providers ask that the data be used for reference only, never instead of the actual signal.
 */
import { distanceM } from '../src/domain/geo.js';
import { isAllowedCaller, json } from './odsayProxy.js';
import type { BusEnv } from './busArrivals.js';

const BASE = 'https://apis.data.go.kr/B551982/rti';
const PAGE = 1000;
const MAX_PAGES = 20;
const MAP_TTL_MS = 12 * 3600_000;
const SIGNAL_TTL_MS = 1_000;
const TDATA = 'https://t-data.seoul.go.kr/apig/apiman-gateway/tapi/v2xSignalPhaseTimingFusionCurrentInfo/1.0';
const SEOUL = '1100000000';
/** One T-Data call per intersection, so only the nearest few. */
const SEOUL_NEAREST = 4;
/** T-Data allows 1,000 calls a day, so a crosswalk query asks about two junctions at most. */
const SEOUL_AT_JUNCTIONS = 2;
/** Same reach as the client's crosswalk matching (domain/crosswalkSignal.ts). */
const AT_MAX_M = 50;
/** Older states than this are not shown. */
export const MAX_AGE_MS = 15_000;
/** A state stamped further ahead than this has an unreliable clock and counts as undated. */
export const MAX_SKEW_MS = 3_000;

export interface SignalEnv extends BusEnv {
  TDATA_API_KEY?: string;
}

export const DIRECTIONS = [
  ['nt', '북'],
  ['et', '동'],
  ['st', '남'],
  ['wt', '서'],
  ['ne', '북동'],
  ['se', '남동'],
  ['sw', '남서'],
  ['nw', '북서'],
] as const;

export type Phase = 'go' | 'clear' | 'stop' | 'unknown';

/**
 * SAE J2735 MovementPhaseState names → what a pedestrian needs to know. In live Seoul data a walk runs
 * protected → permissive → stop, so `permissive-Movement-Allowed` is the flashing part, when nobody
 * should start crossing. Only `protected` is shown as 보행.
 */
export function phaseOf(name: string): Phase {
  const n = name.toLowerCase();
  if (n === 'protected-movement-allowed') return 'go';
  if (/permissive-movement-allowed|clearance|caution/.test(n)) return 'clear';
  if (/stop/.test(n)) return 'stop';
  return 'unknown';
}

/** "2026-03-12 10:04:01.587" or "20261208151832" (KST) → epoch ms. */
export function parseKstStamp(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const d = s.replace(/\D/g, '');
  if (d.length < 14) return null;
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}${d.length > 14 ? `.${d.slice(14, 17).padEnd(3, '0')}` : ''}+09:00`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export interface Intersection {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface PedSignal {
  dir: string;
  label: string;
  phase: Phase;
  /** Remaining time in seconds at observedAt; null when not given. */
  remaining: number | null;
}

export interface NearIntersection extends Intersection {
  distance: number;
  /** How old the signal state was when the server answered; null when no usable state. */
  ageMs: number | null;
  signals: PedSignal[];
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** Accepts both `{response:{header,body}}` and `{header,body}`; items as array, single object or empty. */
export function readPage(body: unknown): { rows: Row[]; total: number; error?: string } {
  const root = ((body as { response?: unknown })?.response ?? body) as { header?: Row; body?: Row };
  const code = str(root?.header?.resultCode);
  const items = (root?.body?.items as { item?: unknown } | unknown[] | undefined) ?? undefined;
  const raw = Array.isArray(items) ? items : (items as { item?: unknown })?.item;
  const rows = (Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []) as Row[];
  const total = Number(str(root?.body?.totalCount)) || rows.length;
  // No data (documented as K03; the live API answers "K3") is an empty result, not a failure.
  if (/^K0?3$/.test(code)) return { rows: [], total: 0 };
  if (code && code !== 'K0' && !rows.length) return { rows, total: 0, error: `${code} ${str(root?.header?.resultMsg)}`.trim() };
  return { rows, total };
}

/**
 * Units of the nationwide `RmndCs` per region. The spec says centiseconds, but live Ulsan data falls
 * by 10000 over 10 s of `totDt` (checked 2026-12-22), i.e. milliseconds. Seoul uses T-Data instead.
 */
export const UNITS_PER_SECOND: Record<string, number> = { '3100000000': 1000 };
export const unitsPerSecond = (stdgCd: string) => UNITS_PER_SECOND[stdgCd] ?? 100;

export const NATIONWIDE_FIELDS = { time: 'PdsgRmndCs', state: 'PdsgSttsNm' };
export const SEOUL_FIELDS = { time: 'PdsgRmdrCs', state: 'PdsgStatNm' };

export function pedestrianSignals(row: Row, perSecond = 100, fields = NATIONWIDE_FIELDS): PedSignal[] {
  return DIRECTIONS.flatMap(([dir, label]) => {
    const state = str(row[`${dir}${fields.state}`]);
    const time = str(row[`${dir}${fields.time}`]);
    const raw = time ? Number(time) : NaN;
    if (!state && !time) return [];
    // Sentinels such as 36001 ("unknown" in SPaT) and anything ≥ 6 minutes are not a countdown.
    const sec = raw / perSecond;
    const remaining = Number.isFinite(sec) && sec >= 0 && sec < 360 && raw !== 36001 ? Math.round(sec * 10) / 10 : null;
    return [{ dir, label, phase: phaseOf(state), remaining }];
  });
}

/** Region code for a point: Ulsan if inside its bounding box, else Seoul. */
export const regionOf = (lat: number, lng: number) => (lat > 35.3 && lat < 35.8 && lng > 128.9 && lng < 129.5 ? '3100000000' : '1100000000');

type Fetch = typeof fetch;

async function fetchAll(op: string, stdgCd: string, key: string, f: Fetch): Promise<{ rows: Row[]; error?: string }> {
  const page = async (n: number): Promise<{ rows: Row[]; total: number; error?: string }> => {
    const url = `${BASE}/${op}?serviceKey=${encodeURIComponent(key)}&pageNo=${n}&numOfRows=${PAGE}&type=json&stdgCd=${stdgCd}`;
    const res = await f(url);
    const text = (await res.text()).split(key).join('***');
    try {
      return readPage(JSON.parse(text));
    } catch {
      const reason = text.match(/<returnAuthMsg>([^<]+)</)?.[1] ?? text.match(/<resultMsg>([^<]+)</)?.[1] ?? `upstream-not-json (HTTP ${res.status})`;
      return { rows: [], total: 0, error: reason };
    }
  };
  const head = await page(1);
  if (head.error || !head.rows.length) return { rows: head.rows, ...(head.error ? { error: head.error } : {}) };
  // The first page says how many there are; the rest come together, not one after another.
  const pages = Math.min(MAX_PAGES, Math.ceil(head.total / head.rows.length));
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
  const error = rest.find((r) => r.error)?.error;
  return { rows: [head, ...rest].flatMap((r) => r.rows), ...(error ? { error } : {}) };
}

/** The list takes many calls, so after a failure it is not asked for with every poll. */
const MAP_RETRY_MS = 60_000;
const mapFailed = new Map<string, { at: number; error: string }>();
const mapCache = new Map<string, { at: number; list: Intersection[] }>();
const signalCache = new Map<string, { at: number; rows: Promise<{ byId: Map<string, Row>; error?: string }> }>();

async function intersections(stdgCd: string, key: string, f: Fetch): Promise<{ list: Intersection[]; error?: string }> {
  const hit = mapCache.get(stdgCd);
  if (hit && Date.now() - hit.at < MAP_TTL_MS) return { list: hit.list };
  // An old complete list still holds; junctions hardly change.
  const instead = (error: string) => (hit ? { list: hit.list } : { list: [], error });
  const bad = mapFailed.get(stdgCd);
  if (bad && Date.now() - bad.at < MAP_RETRY_MS) return instead(bad.error);
  const { rows, error } = await fetchAll('crsrd_map_info', stdgCd, key, f);
  // Not even with some of the pages: a junction missing from the list would make a crosswalk between two
  // look like it has only one, and show the wrong light.
  if (error || !rows.length) {
    const why = error ?? 'no-junctions';
    mapFailed.set(stdgCd, { at: Date.now(), error: why });
    return instead(why);
  }
  const list = rows
    .map((r) => ({ id: str(r.crsrdId), name: str(r.crsrdNm), lat: Number(str(r.mapCtptIntLat)), lng: Number(str(r.mapCtptIntLot)) }))
    .filter((i) => i.id && Number.isFinite(i.lat) && Number.isFinite(i.lng) && i.lat !== 0);
  mapCache.set(stdgCd, { at: Date.now(), list });
  return { list };
}

function signals(stdgCd: string, key: string, f: Fetch) {
  const hit = signalCache.get(stdgCd);
  if (hit && Date.now() - hit.at < SIGNAL_TTL_MS) return hit.rows;
  // Concurrent requests within the TTL share one upstream fetch.
  const rows = fetchAll('tl_drct_info', stdgCd, key, f).then(({ rows, error }) => ({
    byId: new Map(rows.map((r) => [str(r.crsrdId), r] as const)),
    error,
  }));
  signalCache.set(stdgCd, { at: Date.now(), rows });
  return rows;
}

type SeoulResult = { row?: Row; error?: string };
const seoulCache = new Map<string, { at: number; row: Promise<SeoulResult> }>();

function seoulSignal(id: string, key: string, f: Fetch): Promise<SeoulResult> {
  const hit = seoulCache.get(id);
  if (hit && Date.now() - hit.at < SIGNAL_TTL_MS) return hit.row;
  const row = (async (): Promise<SeoulResult> => {
    const res = await f(`${TDATA}?apikey=${encodeURIComponent(key)}&type=json&pageNo=1&numOfRows=1&itstId=${encodeURIComponent(id)}`);
    const text = (await res.text()).split(key).join('***');
    try {
      const body = JSON.parse(text) as unknown;
      if (!Array.isArray(body)) return { error: `tdata-unexpected (HTTP ${res.status}) ${text.slice(0, 120)}` };
      return { row: (body as Row[]).find((r) => str(r.itstId) === id) };
    } catch {
      return { error: `tdata-not-json (HTTP ${res.status})` };
    }
  })().catch((): SeoulResult => ({ error: 'tdata-unreachable' }));
  seoulCache.set(id, { at: Date.now(), row });
  return row;
}

export function clearSignalCaches() {
  mapCache.clear();
  mapFailed.clear();
  signalCache.clear();
  seoulCache.clear();
}

/** Drop states we cannot date or that are too old to still be true. */
function fresh(i: Intersection & { distance: number }, observedAt: number | null, signals: PedSignal[]): NearIntersection {
  const age = observedAt === null ? null : Date.now() - observedAt;
  return age === null || age > MAX_AGE_MS || age < -MAX_SKEW_MS ? { ...i, ageMs: null, signals: [] } : { ...i, ageMs: Math.max(0, age), signals };
}

export async function handleSignals(request: Request, env: SignalEnv, f: Fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.DATA_GO_KR_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const q = new URL(request.url).searchParams;
  const lat = Number(q.get('lat')), lng = Number(q.get('lng'));
  const radius = Math.min(600, Math.max(50, Number(q.get('radius')) || 300));
  if (!(lat > 33 && lat < 39 && lng > 124 && lng < 132)) return json({ error: 'bad-coordinates' }, 400);

  // at=lat,lng;lat,lng: the middles of the walking path's crosswalks. Only their junctions are asked about.
  const at = (q.get('at') ?? '')
    .split(';')
    .slice(0, 6)
    .map((p) => p.split(',').map(Number) as [number, number])
    .filter(([a, b]) => a > 33 && a < 39 && b > 124 && b < 132);
  if (q.has('at') && !at.length) return json({ error: 'bad-coordinates' }, 400);

  const stdgCd = regionOf(lat, lng);
  try {
    const map = await intersections(stdgCd, key, f);
    if (map.error) return json({ observedAt: Date.now(), intersections: [], upstreamError: map.error });
    const from = at.length ? at : ([[lat, lng]] as [number, number][]);
    // With crosswalks, every junction in reach of one is returned, asked about or not: the client
    // must see a second junction to know a crosswalk is ambiguous.
    const near = map.list
      .map((i) => ({ ...i, distance: Math.round(Math.min(...from.map((p) => distanceM(p, [i.lat, i.lng])))) }))
      .filter((i) => i.distance <= (at.length ? AT_MAX_M : radius))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 12);
    if (!near.length) return json({ observedAt: Date.now(), intersections: [] });
    const debug = q.get('debug') === '1';

    if (stdgCd === SEOUL) {
      const tkey = env.TDATA_API_KEY?.trim();
      if (!tkey) return json({ observedAt: Date.now(), intersections: [], upstreamError: 'server-missing-tdata-key' });
      // For crosswalks: in path order, the ones with exactly one junction, however close to its centre.
      const wanted = new Set<string>();
      for (const point of at) {
        const here = near.filter((i) => distanceM(point, [i.lat, i.lng]) <= AT_MAX_M);
        // Crosswalks close to the centre are mid-road ones; the client decides whether they pair.
        if (here.length === 1 && wanted.size < SEOUL_AT_JUNCTIONS) wanted.add(here[0]!.id);
      }
      const nearest = at.length ? near.filter((i) => wanted.has(i.id)) : near.slice(0, SEOUL_NEAREST);
      const unasked = at.length ? near.filter((i) => !wanted.has(i.id)).map((i) => fresh(i, null, [])) : [];
      const rows = await Promise.all(nearest.map((i) => seoulSignal(i.id, tkey, f)));
      const out = nearest.map((i, n) => {
        const row = rows[n]!.row;
        const at = row ? Date.parse(str(row.regDt)) : NaN;
        return fresh(i, Number.isFinite(at) ? at : null, row ? pedestrianSignals(row, 10, SEOUL_FIELDS) : []);
      });
      // ?debug=1: timing fields, pedestrian values and straight-ahead phases (to work out which crosswalk
      // each pedestrian direction means), to check against live data.
      const raw = debug
        ? rows.map(({ row, error }, n) => ({
            id: nearest[n]!.id,
            error,
            ...Object.fromEntries(Object.entries(row ?? {}).filter(([k, v]) => /Pdsg|StsgStatNm$|^regDt$|^trsm|^msgCreat|^itstId$/.test(k) && v !== null)),
          }))
        : undefined;
      const failed = rows.length && rows.every((r) => r.error) ? rows[0]!.error : undefined;
      return json({ observedAt: Date.now(), intersections: [...out, ...unasked], ...(raw ? { raw } : {}), ...(failed ? { upstreamError: failed } : {}) });
    }

    const sig = await signals(stdgCd, key, f);
    const out = near.map((i) => {
      const row = sig.byId.get(i.id);
      return fresh(i, row ? parseKstStamp(row.totDt) : null, row ? pedestrianSignals(row, unitsPerSecond(stdgCd)) : []);
    });
    const first = sig.byId.get(near[0]!.id);
    const raw =
      debug && first
        ? Object.fromEntries(Object.entries(first).filter(([k, v]) => /RmndCs$|SttsNm$|^totDt$|^crsrdId$/.test(k) && str(v)))
        : undefined;
    return json({ observedAt: Date.now(), intersections: out, ...(raw ? { raw } : {}), ...(sig.error ? { upstreamError: sig.error } : {}) });
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
}
