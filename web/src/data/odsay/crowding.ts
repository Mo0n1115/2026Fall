import { legStatistic, type CongestionTable } from '../../domain/subwayCongestion';
import { isTransit, type Route } from '../../domain/types';
import { busSnapshot, type BusPayload } from '../realtime/bus';

/** Current bus crowding is only applied to a bus boarded within this time of departure. */
export const LIVE_BUS_WINDOW_MS = 10 * 60_000;

/**
 * Fill each transit leg's crowding from real sources:
 * subway → Seoul Metro statistics at the expected time; first bus (boarded soon) → its live crowding.
 * Anything else stays null ("정보 없음"), never a guess.
 */
export async function addCrowding(
  routes: Route[],
  departAt: number,
  table: CongestionTable | null,
  busArrivals: (arsId: string) => Promise<BusPayload | null>,
): Promise<Route[]> {
  const pending = new Map<string, Promise<BusPayload | null>>();
  const bus = (arsId: string) => {
    if (!pending.has(arsId)) pending.set(arsId, busArrivals(arsId).catch(() => null));
    return pending.get(arsId)!;
  };
  return Promise.all(
    routes.map(async (route) => {
      let elapsed = 0;
      const legs = await Promise.all(
        route.legs.map(async (leg) => {
          const startAt = departAt + elapsed * 1000;
          elapsed += leg.duration;
          if (!isTransit(leg)) return leg;
          if (leg.mode === 'SUBWAY') return { ...leg, congestion: table ? legStatistic(leg, startAt, table) : null };
          if (leg.busStop?.arsId && startAt - departAt <= LIVE_BUS_WINDOW_MS) {
            const payload = await bus(leg.busStop.arsId);
            const crowd = payload && !payload.upstreamError ? busSnapshot(leg, payload)?.vehicles[0]?.crowd : undefined;
            if (crowd) return { ...leg, congestion: { level: crowd, source: 'realtime' as const, observedAt: payload!.observedAt, basis: '지금 오는 버스' } };
          }
          return { ...leg, congestion: null };
        }),
      );
      return { ...route, legs };
    }),
  );
}
