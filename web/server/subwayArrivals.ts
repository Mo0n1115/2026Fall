/**
 * Seoul real-time subway arrivals (서울 열린데이터광장 실시간 지하철 도착정보), relayed server-side
 * so the key stays hidden and the HTTP-only upstream can be used from an HTTPS page.
 *
 * Fields per the official realtimeStationArrival spec: subwayId, updnLine (상행/내선, 하행/외선),
 * trainLineNm ("성수행 - 구로디지털단지방면": terminal - next station), btrainNo, bstatnNm,
 * barvlDt (seconds), recptnDt (when the row was generated), arvlMsg2, arvlCd
 * (0 진입 1 도착 2 출발 3 전역출발 4 전역진입 5 전역도착 99 운행중).
 * The spec asks clients to correct for the gap between recptnDt and now; countdowns are
 * therefore computed from recptnDt + barvlDt, not from the time of our request.
 * Stations outside Seoul (e.g. 광명, 서동탄, 춘천) are not provided.
 */
import { isExpress } from '../src/domain/line.js';
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';

export interface SubwayEnv extends ProxyEnv {
  SEOUL_SUBWAY_API_KEY?: string;
}

export interface SubwayTrain {
  /** e.g. "2호선", derived from subwayId. */
  line: string;
  subwayId: string;
  /** 상행/하행/내선/외선 */
  updown: string;
  /** e.g. "성수행 - 신당방면" */
  heading: string;
  terminal: string;
  /** It does not stop everywhere. */
  express: boolean;
  /** Seconds from receivedAt, when the provider gives one (> 0). */
  seconds: number | null;
  /** Provider message, e.g. "전역 도착", "3분 후 (강남)". */
  message: string;
  code: string;
  /** Train number (btrainNo), used to follow the boarded train with the position API. */
  trainNo: string;
  /** Epoch ms when the provider generated this row. */
  receivedAt: number | null;
}

const LINES: Record<string, string> = {
  '1001': '1호선', '1002': '2호선', '1003': '3호선', '1004': '4호선', '1005': '5호선', '1006': '6호선',
  '1007': '7호선', '1008': '8호선', '1009': '9호선', '1032': 'GTX-A', '1061': '중앙선', '1063': '경의중앙선',
  '1065': '공항철도', '1067': '경춘선', '1075': '수인분당선', '1077': '신분당선', '1081': '경강선',
  '1092': '우이신설선', '1093': '서해선', '1094': '신림선',
};

/** "2026-12-02 15:30:12(.0)" in KST → epoch ms. */
export function parseKst(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}+09:00`);
  return Number.isFinite(t) ? t : null;
}

/** Normalise the upstream payload; tolerant of missing fields, never guesses values. */
export function normalizeSubway(body: unknown): { trains: SubwayTrain[]; error?: string } {
  const b = body as { realtimeArrivalList?: Record<string, unknown>[]; errorMessage?: { code?: string; message?: string }; code?: string; message?: string };
  const err = b?.errorMessage ?? (b?.code ? { code: b.code, message: b.message } : undefined);
  const rows = Array.isArray(b?.realtimeArrivalList) ? b.realtimeArrivalList : [];
  if (!rows.length && err && err.code !== 'INFO-000') return { trains: [], error: `${err.code ?? ''} ${err.message ?? ''}`.trim() };
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
  return {
    trains: rows.map((r) => {
      const subwayId = str(r.subwayId);
      const secs = Number(str(r.barvlDt));
      return {
        line: LINES[subwayId] ?? subwayId,
        subwayId,
        updown: str(r.updnLine),
        heading: str(r.trainLineNm),
        terminal: str(r.bstatnNm),
        express: isExpress(`${str(r.btrainSttus)} ${str(r.trainLineNm)}`),
        seconds: Number.isFinite(secs) && secs > 0 ? secs : null,
        message: str(r.arvlMsg2),
        code: str(r.arvlCd),
        trainNo: str(r.btrainNo),
        receivedAt: parseKst(r.recptnDt),
      };
    }),
  };
}

const UPSTREAM = 'http://swopenAPI.seoul.go.kr/api/subway';

/** Station names the arrival API spells differently, from the dataset's official "역조회시 참조" note. */
export const STATION_ALIASES: Record<string, string> = {
  응암: '응암순환(상선)',
  공릉: '공릉(서울산업대입구)',
  남한산성입구: '남한산성입구(성남법원, 검찰청)',
  대모산입구: '대모산',
  천호: '천호(풍납토성)',
  몽촌토성: '몽촌토성(평화의문)',
};

/** The API names stations without "역" (서울역 → 서울). */
export const apiStation = (name: string) => {
  const plain = name.trim().replace(/역$/, '');
  return STATION_ALIASES[plain] ?? plain;
};

/** Trains on their way to a station; `down` when the source gave no readable answer. */
export async function stationArrivals(station: string, key: string, upstreamFetch: typeof fetch): Promise<{ trains: SubwayTrain[]; error?: string; down?: { error: string; status?: number } }> {
  try {
    const res = await upstreamFetch(`${UPSTREAM}/${encodeURIComponent(key)}/json/realtimeStationArrival/0/30/${encodeURIComponent(station)}`);
    const text = (await res.text()).split(key).join('***');
    try {
      return normalizeSubway(JSON.parse(text));
    } catch {
      return { trains: [], down: { error: 'upstream-not-json', status: res.status } };
    }
  } catch {
    return { trains: [], down: { error: 'upstream-unreachable' } };
  }
}

export async function handleSubwayArrivals(request: Request, env: SubwayEnv, upstreamFetch: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.SEOUL_SUBWAY_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);

  const station = apiStation(new URL(request.url).searchParams.get('station') ?? '');
  if (!station || station.length > 30) return json({ error: 'bad-station' }, 400);

  const { trains, error, down } = await stationArrivals(station, key, upstreamFetch);
  if (down) return json(down, 502);
  return json({ station, observedAt: Date.now(), trains, ...(error ? { upstreamError: error } : {}) });
}
