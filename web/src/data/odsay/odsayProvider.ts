import { createDemoProvider } from '../demo/demoProvider';
import type { TransitProvider } from '../provider';
import { OdsayError, odsayRoutes, type OdsayResponse } from './odsay';

/**
 * Base path of the 틈 server API (Netlify functions in web/netlify/functions). Same origin by default;
 * an empty VITE_TRANSIT_API disables real routes (e.g. on the static GitHub Pages build).
 */
export const TRANSIT_API: string = (import.meta.env.VITE_TRANSIT_API ?? '/api').trim().replace(/\/$/, '');

/**
 * Real routes from ODsay through the 틈 server function (which holds the key).
 * Crowding, arrivals and seating are still synthetic and labelled as such.
 */
export function createOdsayProvider(apiBase = TRANSIT_API): TransitProvider {
  const demo = createDemoProvider(0);
  return {
    source: 'forecast',
    label: 'ODsay 경로',
    searchPlaces: demo.searchPlaces,
    async findRoutes(origin, destination, departAt) {
      const [sy, sx] = origin.position;
      const [ey, ex] = destination.position;
      let res: Response;
      try {
        res = await fetch(`${apiBase}/route?sx=${sx}&sy=${sy}&ex=${ex}&ey=${ey}`);
      } catch {
        throw new OdsayError('network', '경로 서버에 연결할 수 없어요');
      }
      const body = (await res.json().catch(() => ({}))) as OdsayResponse & { error?: unknown };
      if (!res.ok && typeof body.error === 'string') throw new OdsayError(body.error, `경로 서버 오류 (${body.error})`);
      return odsayRoutes(body, origin, destination, departAt);
    },
    getArrivals: demo.getArrivals,
    getSeating: demo.getSeating,
  };
}
