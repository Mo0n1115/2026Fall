import { createDemoProvider } from '../demo/demoProvider';
import { inOwnTime } from '../ownTime';
import type { TransitProvider } from '../provider';
import type { ArrivalSnapshot, Leg, Place, Route } from '../../domain/types';
import { joinRoutes } from '../../domain/waypoints';
import type { CongestionTable } from '../../domain/subwayCongestion';
import { hasCarTable, type CarTable } from '../../domain/carCrowding';
import { isLater } from '../../domain/departure';
import { addCrowding } from './crowding';
import { OdsayError, odsayRoutes, type OdsayResponse } from './odsay';
import { busSnapshot, type BusPayload } from '../realtime/bus';
import { subwaySnapshot, type SubwayPayload } from '../realtime/subway';

/**
 * Base path of the 틈 server API (Netlify functions in web/netlify/functions). Same origin by default;
 * an empty VITE_TRANSIT_API disables real routes (e.g. on the static GitHub Pages build).
 */
export const TRANSIT_API: string = (import.meta.env.VITE_TRANSIT_API ?? '/api').trim().replace(/\/$/, '');

/**
 * Real routes from ODsay through the 틈 server function (which holds the key).
 * Arrivals are real-time (Seoul subway; Seoul, Gyeonggi and Incheon buses); crowding comes from Seoul Metro statistics (subway)
 * and the next bus's live load; nothing on a real route is made up.
 */
const SHARE_MS = 20_000;
const SEARCH_WAIT_MS = 2_000;

const files = new Map<string, Promise<unknown>>();
/** Seoul Metro statistics, bundled as static files; each loaded once, a failure tried again. */
function dataFile<T>(name: string): Promise<T | null> {
  let file = files.get(name) as Promise<T | null> | undefined;
  if (!file) {
    file = fetch(`${import.meta.env.BASE_URL}data/${name}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
      .catch(() => null);
    files.set(name, file);
    void file.then((t) => t ?? files.delete(name));
  }
  return file;
}

export function createOdsayProvider(apiBase = TRANSIT_API): TransitProvider {
  const demo = createDemoProvider(0);
  // One request per stop or station for a short while: the search and the route screen ask for the same.
  const recent = new Map<string, { at: number; body: Promise<unknown> }>();
  const get = <T,>(path: string): Promise<T | null> => {
    const hit = recent.get(path);
    if (hit && Date.now() - hit.at < SHARE_MS) return hit.body as Promise<T | null>;
    const asked = Date.now();
    const body = fetch(`${apiBase}${path}`)
      .then(async (res) => (res.ok ? ((await res.json()) as T & { upstreamError?: string }) : null))
      .then((b) => (b && !b.upstreamError ? inOwnTime(b, asked) : null))
      .catch(() => null);
    recent.set(path, { at: Date.now(), body });
    void body.then((b) => b || recent.delete(path)); // a failure is retried
    return body;
  };
  /** Real-time arrivals at the leg's boarding stop; null when there is no source or it failed. */
  const liveArrivals = async (leg: Leg): Promise<ArrivalSnapshot | null> => {
    if (leg.mode === 'SUBWAY') {
      const payload = await get<SubwayPayload>(`/arrivals/subway?station=${encodeURIComponent(leg.from.name)}`);
      if (!payload) return null;
      return subwaySnapshot(leg, payload) ?? { source: 'realtime', observedAt: Date.now(), validForMs: 60_000, vehicles: [] };
    }
    if (leg.mode === 'BUS' && (leg.busStop?.regionId || leg.busStop?.arsId)) {
      const { regionId, arsId } = leg.busStop;
      const payload = await get<BusPayload>(`/arrivals/bus?${regionId ? `stationId=${regionId}` : `arsId=${arsId}`}`);
      if (!payload) return null;
      return busSnapshot(leg, payload) ?? { source: 'realtime', observedAt: Date.now(), validForMs: 60_000, vehicles: [] };
    }
    return null;
  };
  const search = async (origin: Place, destination: Place): Promise<Route[]> => {
    const [sy, sx] = origin.position;
    const [ey, ex] = destination.position;
    let res: Response;
    try {
      res = await fetch(`${apiBase}/route?sx=${sx}&sy=${sy}&ex=${ex}&ey=${ey}`);
    } catch {
      throw new OdsayError('network', '경로 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
    }
    const body = (await res.json().catch(() => ({}))) as OdsayResponse & { error?: unknown };
    if (!res.ok && typeof body.error === 'string') throw new OdsayError(body.error, `경로 서버에 문제가 생겼습니다 (${body.error}). 잠시 뒤 다시 시도해 주세요.`);
    // A gateway's own error page has no code: that is not "no route".
    if (!res.ok && !body.error) throw new OdsayError('http', '경로 서버가 응답하지 않습니다. 잠시 뒤 다시 시도해 주세요.');
    return odsayRoutes(body, origin, destination);
  };
  return {
    source: 'forecast',
    label: 'ODsay 경로',
    searchPlaces: demo.searchPlaces,
    async findRoutes(origin, destination, departAt, vias = []) {
      const table = dataFile<CongestionTable>('subway-congestion'); // loads alongside the search
      // ODsay has no waypoint parameter: each part is searched on its own (one billed call each).
      const stops = [origin, ...vias, destination];
      const parts = await Promise.all(stops.slice(1).map((to, i) => search(stops[i]!, to).catch((e: unknown) => {
        if (!vias.length || !(e instanceof OdsayError) || e.code !== '-98') throw e;
        throw new OdsayError('-98', `${stops[i]!.name}에서 ${to.name}까지는 700m 이내라 대중교통 경로가 없습니다. 경유지를 빼거나 바꿔 주세요.`);
      })));
      const routes = joinRoutes(parts, vias);
      // A slow arrival service must not hold the whole result back.
      const deadline = new Promise<null>((done) => setTimeout(done, SEARCH_WAIT_MS, null));
      const soon = (leg: Leg) => (isLater(departAt, Date.now()) ? Promise.resolve(null) : Promise.race([liveArrivals(leg), deadline]));
      const cars = routes.some((r) => r.legs.some(hasCarTable)) ? await dataFile<CarTable>('car-crowding') : null;
      return addCrowding(routes, departAt, await table, soon, cars);
    },
    async getArrivals(route, legIndex, now) {
      const leg = route.legs[legIndex];
      // Without a source, or when it fails, a real route says "정보 없음" rather than show made-up times.
      return (leg && (await liveArrivals(leg))) || { source: 'realtime', observedAt: now, validForMs: 60_000, vehicles: [] };
    },
    // No public per-car seat data exists; real routes show evidence-based boarding hints instead.
    async getSeating() {
      return null;
    },
  };
}
