import { createDemoProvider } from '../demo/demoProvider';
import type { TransitProvider } from '../provider';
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
 * Subway and bus arrivals are real-time (Seoul); route crowding and seating are still synthetic and labelled as such.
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
    async getArrivals(route, legIndex, now) {
      const leg = route.legs[legIndex];
      // Real-time subway arrivals at the boarding station; buses (and failures) stay demo.
      if (leg?.mode === 'SUBWAY') {
        try {
          const res = await fetch(`${apiBase}/arrivals/subway?station=${encodeURIComponent(leg.from.name)}`);
          const payload = res.ok ? ((await res.json()) as SubwayPayload & { upstreamError?: string }) : null;
          if (payload && !payload.upstreamError) {
            const snapshot = subwaySnapshot(leg, payload);
            if (snapshot) return snapshot;
            return { source: 'realtime', observedAt: now, validForMs: 60_000, vehicles: [] };
          }
        } catch {
          /* fall through to demo */
        }
      }
      // Real-time Seoul bus arrivals at the boarding stop (ARS number from ODsay).
      if (leg?.mode === 'BUS' && leg.busStop?.arsId) {
        try {
          const res = await fetch(`${apiBase}/arrivals/bus?arsId=${leg.busStop.arsId}`);
          const payload = res.ok ? ((await res.json()) as BusPayload) : null;
          if (payload && !payload.upstreamError) {
            return busSnapshot(leg, payload) ?? { source: 'realtime', observedAt: now, validForMs: 60_000, vehicles: [] };
          }
        } catch {
          /* fall through to demo */
        }
      }
      return demo.getArrivals(route, legIndex, now);
    },
    getSeating: demo.getSeating,
  };
}
