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
 * The provider asks that the data be used for reference only, never instead of the actual signal.
 */
import { distanceM } from '../src/domain/geo.js';
import { isAllowedCaller, json } from './odsayProxy.js';
import type { BusEnv } from './busArrivals.js';

const BASE = 'https://apis.data.go.kr/B551982/rti';
const PAGE = 1000;
const MAX_PAGES = 20;
const MAP_TTL_MS = 12 * 3600_000;
const SIGNAL_TTL_MS = 3_000;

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

/** SAE J2735 MovementPhaseState names → what a pedestrian needs to know. */
export function phaseOf(name: string): Phase {
  const n = name.toLowerCase();
  if (/movement-allowed/.test(n)) return 'go';
  if (/clearance|caution/.test(n)) return 'clear';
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
  observedAt: number | null;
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
 * Units of `RmndCs` per region. The spec says centiseconds, but live Ulsan data falls by 10000 over
 * 10 s of `totDt` (checked 2026-12-22), i.e. milliseconds. Seoul returned no signal data at that time,
 * so it keeps the documented unit until it can be checked.
 */
export const UNITS_PER_SECOND: Record<string, number> = { '3100000000': 1000 };
export const unitsPerSecond = (stdgCd: string) => UNITS_PER_SECOND[stdgCd] ?? 100;

export function pedestrianSignals(row: Row, perSecond = 100): PedSignal[] {
  return DIRECTIONS.flatMap(([dir, label]) => {
    const state = str(row[`${dir}PdsgSttsNm`]);
    const raw = Number(str(row[`${dir}PdsgRmndCs`]));
    if (!state && !str(row[`${dir}PdsgRmndCs`])) return [];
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
  const rows: Row[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${BASE}/${op}?serviceKey=${encodeURIComponent(key)}&pageNo=${page}&numOfRows=${PAGE}&type=json&stdgCd=${stdgCd}`;
    const res = await f(url);
    const text = (await res.text()).split(key).join('***');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      const reason = text.match(/<returnAuthMsg>([^<]+)</)?.[1] ?? text.match(/<resultMsg>([^<]+)</)?.[1] ?? `upstream-not-json (HTTP ${res.status})`;
      return { rows, error: reason };
    }
    const p = readPage(body);
    if (p.error) return { rows, error: p.error };
    rows.push(...p.rows);
    if (!p.rows.length || rows.length >= p.total) break;
  }
  return { rows };
}

const mapCache = new Map<string, { at: number; list: Intersection[] }>();
const signalCache = new Map<string, { at: number; rows: Promise<{ byId: Map<string, Row>; error?: string }> }>();

async function intersections(stdgCd: string, key: string, f: Fetch): Promise<{ list: Intersection[]; error?: string }> {
  const hit = mapCache.get(stdgCd);
  if (hit && Date.now() - hit.at < MAP_TTL_MS) return { list: hit.list };
  const { rows, error } = await fetchAll('crsrd_map_info', stdgCd, key, f);
  if (error && !rows.length) return { list: [], error };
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

export function clearSignalCaches() {
  mapCache.clear();
  signalCache.clear();
}

export async function handleSignals(request: Request, env: BusEnv, f: Fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.DATA_GO_KR_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const q = new URL(request.url).searchParams;
  const lat = Number(q.get('lat')), lng = Number(q.get('lng'));
  const radius = Math.min(600, Math.max(50, Number(q.get('radius')) || 300));
  if (!(lat > 33 && lat < 39 && lng > 124 && lng < 132)) return json({ error: 'bad-coordinates' }, 400);

  const stdgCd = regionOf(lat, lng);
  try {
    const map = await intersections(stdgCd, key, f);
    if (map.error) return json({ observedAt: Date.now(), intersections: [], upstreamError: map.error });
    const near = map.list
      .map((i) => ({ ...i, distance: Math.round(distanceM([lat, lng], [i.lat, i.lng])) }))
      .filter((i) => i.distance <= radius)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 12);
    if (!near.length) return json({ observedAt: Date.now(), intersections: [] });
    const sig = await signals(stdgCd, key, f);
    const out: NearIntersection[] = near.map((i) => {
      const row = sig.byId.get(i.id);
      return { ...i, observedAt: row ? parseKstStamp(row.totDt) : null, signals: row ? pedestrianSignals(row, unitsPerSecond(stdgCd)) : [] };
    });
    // ?debug=1: the nearest intersection's raw non-empty signal fields, to check units against live data.
    const first = sig.byId.get(near[0]!.id);
    const raw =
      q.get('debug') === '1' && first
        ? Object.fromEntries(Object.entries(first).filter(([k, v]) => /RmndCs$|SttsNm$|^totDt$|^crsrdId$/.test(k) && str(v)))
        : undefined;
    return json({ observedAt: Date.now(), intersections: out, ...(raw ? { raw } : {}), ...(sig.error ? { upstreamError: sig.error } : {}) });
  } catch {
    return json({ error: 'upstream-unreachable' }, 502);
  }
}
