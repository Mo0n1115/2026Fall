import { useCallback, useEffect, useRef, useState } from 'react';
import type { TransitProvider } from '../data/provider';
import { isTransit, type ArrivalSnapshot, type Route, type SeatingSnapshot } from '../domain/types';

/**
 * Arrival and seating snapshots for the transit legs that still matter: from leg `from` on, without
 * `skip` (a ride whose vehicle is already chosen). Each refresh spends a limited daily quota.
 * Arrivals are refetched automatically once they go stale.
 */
export function useTransitData(provider: TransitProvider, route: Route | null, now: number, from = 0, skip: number | null = null) {
  const [arrivals, setArrivals] = useState<Map<number, ArrivalSnapshot | null>>(new Map());
  const [seating, setSeating] = useState<Map<number, SeatingSnapshot | null>>(new Map());

  const current = useRef(route);
  current.current = route;

  // A string, so that the list only changes when its content does.
  const wanted = route ? route.legs.flatMap((l, i) => (isTransit(l) && i >= from && i !== skip ? [i] : [])).join() : '';

  const load = useCallback(async () => {
    if (!route || !wanted) return;
    const at = Date.now();
    // Each leg shows as soon as its own answer is in.
    await Promise.all(
      wanted.split(',').map(Number).flatMap((i) => [
        provider.getArrivals(route, i, at).then((v) => current.current === route && setArrivals((m) => new Map(m).set(i, v))),
        provider.getSeating(route, i, at).then((v) => current.current === route && setSeating((m) => new Map(m).set(i, v))),
      ]),
    );
  }, [provider, route, wanted]);

  useEffect(() => {
    setArrivals(new Map());
    setSeating(new Map());
  }, [provider, route]);

  useEffect(() => {
    void load();
  }, [load]);

  // Only the legs still being refreshed: an old answer for a passed leg must not block the others.
  const stale = wanted.split(',').some((i) => {
    const s = i ? arrivals.get(Number(i)) : null;
    return !!s && now - s.observedAt >= s.validForMs;
  });
  useEffect(() => {
    if (stale) void load();
  }, [stale, load]);

  return { arrivals, seating, refresh: load };
}
