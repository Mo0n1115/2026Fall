import { createDemoProvider } from '../demo/demoProvider';
import type { TransitProvider } from '../provider';
import { OdsayError, odsayRoutes, type OdsayResponse } from './odsay';

export const TRANSIT_PROXY_URL: string = (import.meta.env.VITE_TRANSIT_PROXY_URL ?? '').trim().replace(/\/$/, '');

/**
 * Real routes from ODsay through the 틈 Cloudflare Worker (which holds the key).
 * Crowding, arrivals and seating are still synthetic and labelled as such.
 */
export function createOdsayProvider(proxyUrl = TRANSIT_PROXY_URL): TransitProvider {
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
        res = await fetch(`${proxyUrl}/route?sx=${sx}&sy=${sy}&ex=${ex}&ey=${ey}`);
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
