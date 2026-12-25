import { carLoads, type CarTable } from '../../domain/carCrowding';
import { legStatistic, type CongestionTable } from '../../domain/subwayCongestion';
import { isTransit, type ArrivalSnapshot, type Route, type TransitLeg, type Wait } from '../../domain/types';

/** Current bus crowding is only applied to a bus boarded within this time of departure. */
export const LIVE_BUS_WINDOW_MS = 10 * 60_000;
/** Used when the provider gives no interval, so that such a ride never looks like it has no wait. */
const ASSUMED_WAIT_S = { SUBWAY: 4 * 60, BUS: 8 * 60 };

/** On average a rider waits half the interval. */
function usualWait(leg: TransitLeg): Wait {
  return leg.interval && leg.interval > 0
    ? { seconds: Math.round((leg.interval * 60) / 2), source: 'interval' }
    : { seconds: ASSUMED_WAIT_S[leg.mode], source: 'assumed' };
}

/** The first vehicle still there once the rider has walked to the stop. */
const firstThere = (snapshot: ArrivalSnapshot, readyAt: number) =>
  snapshot.vehicles.filter((v) => v.arrivalAt >= readyAt).sort((a, b) => a.arrivalAt - b.arrivalAt)[0];

function liveWait(snapshot: ArrivalSnapshot, readyAt: number): Wait | null {
  if (snapshot.vehicles.length && snapshot.vehicles.every((v) => /운행\s*종료/.test(v.message ?? ''))) return { seconds: 0, source: 'live', ended: true };
  const next = firstThere(snapshot, readyAt);
  return next ? { seconds: Math.round((next.arrivalAt - readyAt) / 1000), source: 'live' } : null;
}

/**
 * Fill each transit leg's waiting time and crowding, and add the waits to the route's duration.
 * Wait: the first ride uses live arrivals when they help, the rest half the usual interval.
 * Crowding: subway → Seoul Metro statistics at the expected time; a bus boarded soon → its live
 * load. Anything else stays null ("정보 없음"), never a guess.
 */
export async function addCrowding(
  routes: Route[],
  departAt: number,
  table: CongestionTable | null,
  arrivals: (leg: TransitLeg) => Promise<ArrivalSnapshot | null>,
  cars: CarTable | null = null,
): Promise<Route[]> {
  return Promise.all(
    routes.map(async (route) => {
      let elapsed = 0;
      let waited = 0;
      let first = true;
      const legs: Route['legs'] = [];
      // In order: each wait moves everything after it later.
      for (const leg of route.legs) {
        const readyAt = departAt + elapsed * 1000;
        elapsed += leg.duration;
        if (!isTransit(leg)) {
          elapsed += leg.to.stay ?? 0; // a waypoint: everything after happens later
          legs.push(leg);
          continue;
        }
        const soon = readyAt - departAt <= LIVE_BUS_WINDOW_MS;
        const live = first || (leg.mode === 'BUS' && soon) ? await arrivals(leg).catch(() => null) : null;
        const wait = (first && live && liveWait(live, readyAt)) || usualWait(leg);
        first = false;
        elapsed += wait.seconds;
        waited += wait.seconds;
        const crowd = leg.mode === 'BUS' && soon ? live && firstThere(live, readyAt)?.crowd : undefined;
        const congestion =
          leg.mode === 'SUBWAY'
            ? table && legStatistic(leg, readyAt + wait.seconds * 1000, table)
            : crowd
              ? { level: crowd, source: 'realtime' as const, observedAt: live!.observedAt, basis: '지금 오는 버스' }
              : null;
        legs.push({ ...leg, wait, congestion, ...(cars ? { carLoads: carLoads(leg, readyAt + wait.seconds * 1000, cars) } : {}) });
      }
      return { ...route, legs, duration: route.duration + waited };
    }),
  );
}
