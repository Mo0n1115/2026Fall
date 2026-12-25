import { useEffect, useRef, useState } from 'react';
import { APART_M, busAlongside, extendTrack, lookAtBuses, type BusLook, type TrackPoint } from '../domain/busMatch';
import { distanceM } from '../domain/geo';
import { busesOnLeg, OWN_BUS_FROM, ownBus } from '../domain/departed';
import type { StopPosition } from '../domain/stopProgress';
import type { LatLng, TransitLeg } from '../domain/types';
import type { BusPayload } from '../data/realtime/bus';

/** Looks per ride: usually two are enough, and the daily limit of the bus source is shared by everyone. */
const MAX_LOOKS = 5;
/** Each route that can be boarded at the stop is a call of its own. With more of them it is not tried: the bus could be one left out. */
const MAX_ROUTES = 3;
const EVERY_MS = 45_000;
/** The rider is asked after this many looks, or this long without them (no position, standing in traffic). Looking goes on. */
const ASK_AFTER = 2;
const ASK_MS = 150_000;
/** Bus positions are up to about a minute old, so the user's own track has to reach back that far. */
const TRACK_MS = 60_000;

/** Gyeonggi's ids start with 2 and Incheon's with 16. */
const SEOUL_ROUTE = /^1(?!6)\d{8}$/;

const blank = (ride: string) => ({ ride, looks: [] as BusLook[], tried: 0, at: 0, busy: false, orders: null as Map<string, number> | null });

/**
 * Finds the bus the user is on, without asking them: first by its place among the stops, which one look can
 * tell, and where that leaves a doubt by riding along with it. Works while `ride` is set (its key; null when there is nothing to find).
 * Everything is forgotten when the guidance ends. Returns whether to wait for it: false when the rider has to be asked.
 * Positions stay in memory here; only the route numbers are sent.
 */
export function useBusMatch(apiBase: string, guiding: boolean, ride: string | null, leg: TransitLeg | undefined, place: StopPosition | null, road: LatLng[][] | undefined, fix: TrackPoint | null, onFound: (bus: { vehId: string; plate: string; routeId?: string }) => void): boolean {
  const routeIds = leg?.busStop?.routeIds ?? [];
  const track = useRef<TrackPoint[]>([]);
  if (fix) track.current = extendTrack(track.current, fix);
  const work = useRef(blank(''));
  const [given, setGiven] = useState('');
  const found = useRef(onFound);
  found.current = onFound;
  // An answer that comes after the user chose a bus or went on is of no use.
  const wanted = useRef(ride);
  wanted.current = ride;
  // Seoul's positions cover its own routes only; one that is missing could be the user's.
  const possible = routeIds.length > 0 && routeIds.length <= MAX_ROUTES && routeIds.every((id) => SEOUL_ROUTE.test(id));

  useEffect(() => {
    if (guiding) return;
    work.current = blank('');
    track.current = [];
    setGiven('');
  }, [guiding]);

  useEffect(() => {
    if (!ride) return;
    const t = setTimeout(() => setGiven(ride), ASK_MS);
    return () => clearTimeout(t);
  }, [ride]);

  useEffect(() => {
    if (!apiBase || !ride || !fix || !possible) return;
    if (work.current.ride !== ride) work.current = blank(ride);
    const w = work.current, t = track.current;
    const last = w.looks.at(-1);
    if (w.busy || w.tried >= MAX_LOOKS || document.visibilityState === 'hidden') return;
    if (Date.now() - w.at < EVERY_MS || !t.length) return;
    const moving = place && place.reached >= OWN_BUS_FROM;
    if (!moving && t.at(-1)!.timestamp - t[0]!.timestamp < TRACK_MS) return;
    // Waiting in traffic tells nothing new.
    if (last && distanceM(last.user, t.at(-1)!.position) < APART_M) return;
    Object.assign(w, { busy: true, at: Date.now(), tried: w.tried + 1 });
    const get = async <T,>(path: string) => {
      const res = await fetch(`${apiBase}${path}`);
      const body = (await res.json()) as T & { upstreamError?: string };
      if (!res.ok || body.upstreamError) throw new Error('bus');
      return body;
    };
    // Where each route has the boarding stop: tells the buses going the other way.
    const orders = async () => {
      if (!w.orders && leg?.busStop?.arsId) {
        const here = await get<BusPayload>(`/arrivals/bus?arsId=${leg.busStop.arsId}`).catch(() => null);
        if (here) w.orders = new Map(here.routes.flatMap((r) => (r.stopOrder ? [[r.routeId, r.stopOrder] as const] : [])));
      }
      return w.orders;
    };
    void Promise.all([orders(), Promise.all(routeIds.map(async (id) => (await get<{ rows?: Record<string, unknown>[] }>(`/buspos?routeId=${id}`)).rows ?? []))])
      .then(([order, rows]) => {
        if (work.current !== w || wanted.current !== ride) return;
        const routeOf = (vehId: string) => routeIds[rows.findIndex((r) => r.some((b) => String(b.vehId) === vehId))];
        const stops = leg?.stopList;
        if (moving && stops && order && routeIds.every((id) => order.has(id))) {
          const mine = ownBus(rows.flatMap((r, i) => busesOnLeg(r, stops, order.get(routeIds[i]!)!, Date.now(), road)), place);
          if (mine) {
            w.tried = MAX_LOOKS;
            return found.current({ ...mine, routeId: routeOf(mine.vehId) });
          }
        }
        const look = lookAtBuses(rows.flat(), track.current);
        if (!look) return;
        w.looks.push(look);
        const bus = busAlongside(w.looks);
        if (!bus) return;
        w.tried = MAX_LOOKS;
        found.current({ ...bus, routeId: routeOf(bus.vehId) });
      })
      .catch(() => {}) // the next look tries again
      .finally(() => {
        w.busy = false;
        if (w.tried >= ASK_AFTER && work.current === w) setGiven(ride);
      });
  }, [apiBase, ride, fix]); // eslint-disable-line

  return !!ride && possible && given !== ride;
}
