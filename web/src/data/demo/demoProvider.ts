import { joinRoutes } from '../../domain/waypoints';
import { distanceM } from '../../domain/geo';
import {
  isTransit,
  type CarOccupancy,
  type Congestion,
  type LatLng,
  type Leg,
  type Place,
  type Route,
  type TransitLeg,
  type WalkLeg,
} from '../../domain/types';
import type { TransitProvider } from '../provider';
import { DEMO_PLACES, searchDemoPlaces } from './places';
import { between, intBetween, pick, seeded } from './random';

/*
 * Synthetic routes between any two points. Geometry is schematic, line names are fictional
 * and every number is generated. Nothing here describes real Seoul transit.
 */

const LAT_M = 111_320;
const lngM = (lat: number) => LAT_M * Math.cos((lat * Math.PI) / 180);
const lerp = (a: LatLng, b: LatLng, t: number): LatLng => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Point `meters` from a towards b, shifted `side` metres to the left of travel. */
function offset(a: LatLng, b: LatLng, meters: number, side = 0): LatLng {
  const dy = (b[0] - a[0]) * LAT_M;
  const dx = (b[1] - a[1]) * lngM(a[0]);
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const east = ux * meters - uy * side;
  const north = uy * meters + ux * side;
  return [a[0] + north / LAT_M, a[1] + east / lngM(a[0])];
}

function curve(a: LatLng, b: LatLng, bend: number, n = 10): LatLng[] {
  const mid = lerp(a, b, 0.5);
  const control = offset(mid, b, 0, bend);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return lerp(lerp(a, control, t), lerp(control, b, t), t);
  });
}

const SUBWAY_LINES = ['초록선', '주황선', '보라선', '하늘선', '갈색선'] as const;
const WAIT = { SUBWAY: 180, BUS: 360 } as const;

function nearestName(p: LatLng, exclude: string[] = []): string | null {
  let best: { name: string; d: number } | null = null;
  for (const place of DEMO_PLACES) {
    if (exclude.includes(place.name)) continue;
    const d = distanceM(p, place.position);
    if (!best || d < best.d) best = { name: place.name, d };
  }
  return best && best.d < 2500 ? best.name : null;
}

function hourLoad(departAt: number): number {
  const h = new Date(departAt).getHours();
  return (h >= 7 && h < 10) || (h >= 18 && h < 20) ? 1 : 0;
}

/** Synthetic crowding for one leg, labelled as demo data. Also used to decorate real routes. */
export function demoCongestion(seedKey: string, mode: 'SUBWAY' | 'BUS', departAt: number): Congestion {
  const rng = seeded(seedKey);
  const base = 1 + hourLoad(departAt) + (mode === 'SUBWAY' ? 0.6 : 0);
  return {
    level: Math.min(4, Math.max(1, Math.round(base + between(rng, -0.7, 1.4)))) as Congestion['level'],
    source: 'demo',
    observedAt: departAt,
  };
}

class RouteBuilder {
  legs: Leg[] = [];
  constructor(private rng: () => number, private departAt: number) {}

  walk(from: Place, to: Place): this {
    const distance = Math.max(30, Math.round((distanceM(from.position, to.position) * 1.3) / 10) * 10);
    const leg: WalkLeg = { mode: 'WALK', from, to, distance, duration: Math.round(distance / 1.2), path: [from.position, to.position] };
    this.legs.push(leg);
    return this;
  }

  ride(mode: 'SUBWAY' | 'BUS', from: Place, to: Place, line: string, opts: { missingCongestion?: number } = {}): this {
    const straight = distanceM(from.position, to.position);
    const distance = Math.round(straight * 1.2);
    const stops = Math.max(1, Math.round(straight / (mode === 'SUBWAY' ? 1300 : 480)));
    const duration = Math.round(mode === 'SUBWAY' ? distance / 9.5 + stops * 25 : distance / 5.2 + stops * 15);
    const base = 1 + hourLoad(this.departAt) + (mode === 'SUBWAY' ? 0.6 : 0);
    const congestion: Congestion | null =
      this.rng() < (opts.missingCongestion ?? 0)
        ? null
        : {
            level: Math.min(4, Math.max(1, Math.round(base + between(this.rng, -0.7, 1.4)))) as Congestion['level'],
            source: 'demo',
            observedAt: this.departAt,
          };
    const leg: TransitLeg = {
      mode,
      line,
      from,
      to,
      distance,
      duration,
      stops,
      headsign: `${to.name.replace(/(역| 정류장)$/, '')}`,
      congestion,
      exit: mode === 'SUBWAY' ? String(intBetween(this.rng, 1, 8)) : undefined,
      path: curve(from.position, to.position, between(this.rng, -0.12, 0.12) * straight),
    };
    this.legs.push(leg);
    return this;
  }

  build(id: string): Route {
    const transit = this.legs.filter(isTransit);
    return {
      id,
      legs: this.legs,
      duration: this.legs.reduce((s, l) => s + l.duration, 0) + transit.reduce((s, l) => s + WAIT[l.mode], 0),
      transfers: Math.max(0, transit.length - 1),
      walkDistance: this.legs.reduce((s, l) => s + (l.mode === 'WALK' ? l.distance : 0), 0),
      source: 'demo',
    };
  }
}

const place = (id: string, name: string, position: LatLng): Place => ({ id, name, position });
const withStation = (name: string) => (name.endsWith('역') ? name : `${name}역`);
/** A station label for any place: its own name if it is a station, else the nearest demo station. */
function stationName(p: Place): string {
  if (p.id !== 'current' && (p.id.startsWith('kakao:') ? /역$/.test(p.name) : true)) return withStation(p.name);
  return withStation(nearestName(p.position) ?? '근처');
}
const stopName = (p: Place) => `${p.id === 'current' ? '근처' : p.name.replace(/역$/, '')} 정류장`;

/** Demo routes are only generated within this straight-line distance. */
export const MAX_DEMO_DISTANCE_M = 60_000;

export function generateRoutes(origin: Place, destination: Place, departAt: number): Route[] {
  const o = origin.position, d = destination.position;
  const dist = distanceM(o, d);
  if (dist < 200 || dist > MAX_DEMO_DISTANCE_M) return [];
  const bucket = Math.floor(departAt / 600_000); // stable for 10 minutes
  const rng = seeded(`${origin.id}|${destination.id}|${o.join()}|${d.join()}|${bucket}`);
  const id = (kind: string) => `${origin.id}>${destination.id}:${kind}`;
  const lines = [...SUBWAY_LINES].sort(() => rng() - 0.5);
  const routes: Route[] = [];

  if (dist < 1800) {
    routes.push(new RouteBuilder(rng, departAt).walk(origin, destination).build(id('walk')));
  }

  // Subway with one transfer, near the middle of the trip.
  if (dist >= 2500) {
    const t = offset(lerp(o, d, between(rng, 0.4, 0.6)), d, 0, between(rng, -0.18, 0.18) * dist);
    const tName = nearestName(t, [origin.name, destination.name]);
    const hub = (suffix: string, p: LatLng) => place(`t${suffix}`, tName ? withStation(tName) : '환승역', p);
    const os = place('os', stationName(origin), offset(o, t, between(rng, 220, 420)));
    const ds = place('ds', stationName(destination), offset(d, t, between(rng, 220, 420)));
    const t1 = hub('1', t);
    const t2 = hub('2', offset(t, d, 40, between(rng, 90, 180)));
    routes.push(
      new RouteBuilder(rng, departAt)
        .walk(origin, os)
        .ride('SUBWAY', os, t1, lines[0]!)
        .walk(t1, t2)
        .ride('SUBWAY', t2, ds, lines[1]!)
        .walk(ds, destination)
        .build(id('subway-transfer')),
    );
  }

  // Direct subway with longer walks at both ends.
  {
    const side = between(rng, 450, 750) * (rng() < 0.5 ? -1 : 1);
    const os = place('os2', stationName(origin), offset(o, d, between(rng, 250, 450), side));
    const ds = place('ds2', stationName(destination), offset(d, o, between(rng, 250, 450), side));
    routes.push(
      new RouteBuilder(rng, departAt).walk(origin, os).ride('SUBWAY', os, ds, lines[2]!).walk(ds, destination).build(id('subway-direct')),
    );
  }

  // Direct bus: little walking, slower.
  {
    const ob = place('ob', stopName(origin), offset(o, d, between(rng, 90, 180), 60));
    const db = place('db', stopName(destination), offset(d, o, between(rng, 90, 180), -60));
    const line = rng() < 0.5 ? `간선 ${intBetween(rng, 100, 799)}` : `지선 ${intBetween(rng, 1000, 7999)}`;
    routes.push(
      new RouteBuilder(rng, departAt)
        .walk(origin, ob)
        .ride('BUS', ob, db, line, { missingCongestion: 0.15 })
        .walk(db, destination)
        .build(id('bus')),
    );
  }

  // Bus then subway.
  if (dist >= 3500) {
    const m = offset(lerp(o, d, between(rng, 0.35, 0.5)), d, 0, between(rng, -0.1, 0.1) * dist);
    const mName = nearestName(m, [origin.name, destination.name]) ?? '중간';
    const ob = place('ob2', stopName(origin), offset(o, m, between(rng, 90, 200), -50));
    const mb = place('mb', `${mName} 정류장`, m);
    const ms = place('ms', withStation(mName), offset(m, d, 120, 80));
    const ds = place('ds3', stationName(destination), offset(d, m, between(rng, 200, 400)));
    routes.push(
      new RouteBuilder(rng, departAt)
        .walk(origin, ob)
        .ride('BUS', ob, mb, `간선 ${intBetween(rng, 100, 799)}`, { missingCongestion: 0.35 })
        .walk(mb, ms)
        .ride('SUBWAY', ms, ds, pick(rng, lines.slice(3)))
        .walk(ds, destination)
        .build(id('bus-subway')),
    );
  }
  return routes;
}

function elapsedBefore(route: Route, legIndex: number): number {
  return route.legs.slice(0, legIndex).reduce((s, l) => s + l.duration + (isTransit(l) ? WAIT[l.mode] : 0), 0);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createDemoProvider(latencyMs = 250): TransitProvider {
  return {
    source: 'demo',
    label: '예시 데이터',
    async searchPlaces(query) {
      return searchDemoPlaces(query);
    },
    async findRoutes(origin, destination, departAt, vias = []) {
      await sleep(latencyMs);
      const stops = [origin, ...vias, destination];
      return joinRoutes(stops.slice(1).map((to, i) => generateRoutes(stops[i]!, to, departAt)), vias);
    },
    async getArrivals(route, legIndex, now) {
      const leg = route.legs[legIndex];
      if (!leg || !isTransit(leg)) return null;
      const rng = seeded(`${route.id}#${legIndex}#${Math.floor(now / 120_000)}`);
      const first = now + (elapsedBefore(route, legIndex) + between(rng, 45, WAIT[leg.mode] * 1.4)) * 1000;
      const second = first + between(rng, 200, leg.mode === 'BUS' ? 720 : 420) * 1000;
      return {
        source: 'demo',
        observedAt: now,
        validForMs: 120_000,
        vehicles: [
          { id: 'first', arrivalAt: Math.round(first) },
          { id: 'second', arrivalAt: Math.round(second) },
        ],
      };
    },
    async getSeating(route, legIndex, now) {
      const leg = route.legs[legIndex];
      if (!leg || leg.mode !== 'SUBWAY') return null;
      const rng = seeded(`${route.id}#${legIndex}#seat#${Math.floor(now / 120_000)}`);
      const level = leg.congestion?.level ?? 2;
      const cars: CarOccupancy[] = Array.from({ length: 8 }, (_, i) => {
        // Middle cars run fuller, as is common near stairs.
        const centre = 1 - Math.abs(i - 3.5) / 3.5;
        const fill = Math.min(1, 0.45 + level * 0.12 + centre * 0.12 + between(rng, -0.15, 0.12));
        return {
          car: i + 1,
          door: `${i + 1}-${intBetween(rng, 1, 4)}`,
          generalSeats: 42,
          occupiedGeneralSeats: Math.min(42, Math.max(0, Math.round(42 * fill))),
          standing: Math.max(0, Math.round((level - 1) * 10 + centre * 10 + between(rng, -6, 8))),
        };
      });
      return { source: 'demo', observedAt: now, cars };
    },
  };
}
