import { useCallback, useEffect, useState } from 'react';
import type { TransitProvider } from '../data/provider';
import { isTransit, type ArrivalSnapshot, type Route, type SeatingSnapshot } from '../domain/types';

/**
 * Arrival and seating snapshots for every transit leg of the selected route.
 * Arrivals are refetched automatically once they go stale.
 */
export function useTransitData(provider: TransitProvider, route: Route | null, now: number) {
  const [arrivals, setArrivals] = useState<Map<number, ArrivalSnapshot | null>>(new Map());
  const [seating, setSeating] = useState<Map<number, SeatingSnapshot | null>>(new Map());

  const load = useCallback(async () => {
    if (!route) return;
    const at = Date.now();
    const legs = route.legs.map((l, i) => [l, i] as const).filter(([l]) => isTransit(l));
    const [a, s] = await Promise.all([
      Promise.all(legs.map(([, i]) => provider.getArrivals(route, i, at).then((v) => [i, v] as const))),
      Promise.all(legs.map(([, i]) => provider.getSeating(route, i, at).then((v) => [i, v] as const))),
    ]);
    setArrivals(new Map(a));
    setSeating(new Map(s));
  }, [provider, route]);

  useEffect(() => {
    setArrivals(new Map());
    setSeating(new Map());
    void load();
  }, [load]);

  const stale = [...arrivals.values()].some((s) => s && now - s.observedAt >= s.validForMs);
  useEffect(() => {
    if (stale) void load();
  }, [stale, load]);

  return { arrivals, seating, refresh: load };
}
