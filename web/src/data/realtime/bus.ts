import type { ArrivalSnapshot, TransitLeg, Vehicle } from '../../domain/types';

/** Shape returned by /api/arrivals/bus (see server/busArrivals.ts). */
export interface BusPayload {
  /** Seoul stop number, or the id of a Gyeonggi or Incheon stop. */
  arsId?: string;
  stationId?: string;
  observedAt: number;
  routes: {
    routeId: string;
    stopOrder?: number | null;
    routeName: string;
    kind?: string | null;
    first?: string | null;
    last?: string | null;
    interval?: number | null;
    vehicles: { vehId?: string; seconds: number | null; message: string; crowd: 1 | 2 | 3 | null; seats: number | null; full: boolean; last: boolean; lowFloor?: boolean }[];
  }[];
  upstreamError?: string;
}

const key = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/**
 * Arrivals at the boarding stop for the routes this leg can use (ODsay lane list),
 * matched by regional route ID or route number. Earliest four vehicles across those routes.
 */
export function busSnapshot(leg: TransitLeg, payload: BusPayload, validForMs = 60_000): ArrivalSnapshot | null {
  const stop = leg.busStop;
  if (!stop) return null;
  const ids = new Set(stop.routeIds);
  const names = new Set(stop.routeNames.map(key));
  const routes = payload.routes
    .filter((r) => ids.has(r.routeId) || (r.routeName && names.has(key(r.routeName))))
    .map((r) => {
      const lane = stop.lanes?.find((l) => l.id === r.routeId);
      return { ...r, routeName: r.routeName || lane?.name || '', kind: r.kind ?? lane?.kind };
    });
  if (!routes.length) return null;

  const several = stop.routeNames.length > 1;
  const rank = (v: Vehicle) => (Number.isFinite(v.arrivalAt) ? v.arrivalAt : /곧 도착/.test(v.message ?? '') ? -Infinity : Infinity);
  const vehicles: Vehicle[] = routes
    .flatMap((r) =>
      r.vehicles.map((v, i) => ({
        id: `${r.routeId || r.routeName}:${i}`,
        vehId: v.vehId,
        routeId: r.routeId || undefined,
        arrivalAt: v.seconds !== null ? payload.observedAt + v.seconds * 1000 : NaN,
        message: v.message || undefined,
        label: several ? r.routeName || undefined : undefined,
        route: r.routeName || undefined,
        kind: r.kind ?? undefined,
        lowFloor: v.lowFloor,
        crowd: v.crowd ?? undefined,
        seats: v.seats ?? undefined,
        full: v.full || undefined,
        last: v.last || undefined,
      })),
    )
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 4);
  const service = routes.flatMap((r) => {
    const parts = [r.first && `첫차 ${r.first}`, r.last && `막차 ${r.last}`, r.interval && `배차 ${r.interval}분`].filter(Boolean);
    return parts.length ? [`${r.routeName} · ${parts.join(' · ')}`] : [];
  });
  return { source: 'realtime', observedAt: payload.observedAt, validForMs, vehicles, service };
}
