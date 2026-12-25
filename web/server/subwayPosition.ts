/**
 * Seoul real-time subway train positions (서울 열린데이터광장 지하철 실시간 열차위치정보, realtimePosition).
 * Output fields per the official spec: subwayId, subwayNm, statnId, statnNm, trainNo, lastRecptnDt,
 * recptnDt, updnLine (0 상행/내선, 1 하행/외선), statnTid, statnTnm, trainSttus (0 진입 1 도착 2 출발
 * 3 전역출발), directAt (1 급행, 0 아님, 7 특급), lstcarAt (1 막차).
 */
import { isAllowedCaller, json } from './odsayProxy.js';
import { parseKst, type SubwayEnv } from './subwayArrivals.js';

export interface TrainPosition {
  trainNo: string;
  line: string;
  station: string;
  /** '0' 진입, '1' 도착, '2' 출발, '3' 전역출발 */
  status: string;
  /** '0' 상행/내선, '1' 하행/외선 */
  updown: string;
  terminal: string;
  express: boolean;
  last: boolean;
  receivedAt: number | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

export function normalizePositions(body: unknown): { trains: TrainPosition[]; error?: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const rows = (Array.isArray(b.realtimePositionList) ? b.realtimePositionList : Object.values(b).find(Array.isArray) ?? []) as Record<string, unknown>[];
  const err = (b.errorMessage ?? b.RESULT ?? (b.code ? { code: b.code, message: b.message } : undefined)) as { code?: string; CODE?: string; message?: string; MESSAGE?: string } | undefined;
  const code = err?.code ?? err?.CODE;
  if (!rows.length && code && code !== 'INFO-000') return { trains: [], error: `${code} ${err?.message ?? err?.MESSAGE ?? ''}`.trim() };
  return {
    trains: rows
      .map((r) => ({
        trainNo: str(r.trainNo),
        line: str(r.subwayNm),
        station: str(r.statnNm),
        status: str(r.trainSttus),
        updown: str(r.updnLine),
        terminal: str(r.statnTnm),
        express: ['1', '7'].includes(str(r.directAt)),
        last: str(r.lstcarAt) === '1',
        receivedAt: parseKst(r.recptnDt) ?? parseKst(r.lastRecptnDt),
      }))
      .filter((t) => t.trainNo && t.station),
  };
}

const UPSTREAM = 'http://swopenAPI.seoul.go.kr/api/subway';

/** Every train of a line now; `down` when the source gave no readable answer. */
export async function linePositions(line: string, key: string, upstreamFetch: typeof fetch): Promise<{ trains: TrainPosition[]; error?: string; down?: { error: string; status?: number } }> {
  try {
    const res = await upstreamFetch(`${UPSTREAM}/${encodeURIComponent(key)}/json/realtimePosition/0/300/${encodeURIComponent(line)}`);
    const text = (await res.text()).split(key).join('***');
    try {
      return normalizePositions(JSON.parse(text));
    } catch {
      return { trains: [], down: { error: 'upstream-not-json', status: res.status } };
    }
  } catch {
    return { trains: [], down: { error: 'upstream-unreachable' } };
  }
}

export async function handleSubwayPosition(request: Request, env: SubwayEnv, upstreamFetch: typeof fetch = fetch): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
  const key = env.SEOUL_SUBWAY_API_KEY?.trim();
  if (!key) return json({ error: 'server-missing-key' }, 500);
  const line = (new URL(request.url).searchParams.get('line') ?? '').trim();
  if (!line || line.length > 20) return json({ error: 'bad-line' }, 400);

  const { trains, error, down } = await linePositions(line, key, upstreamFetch);
  if (down) return json(down, 502);
  return json({ line, observedAt: Date.now(), trains, ...(error ? { upstreamError: error } : {}) });
}
