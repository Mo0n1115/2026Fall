import type { Congestion, LatLng, Leg, Place, Route } from './types';

/** Small hand-built routes for unit tests. */
export const P = (name: string, lat: number, lng: number): Place => ({ id: name, name, position: [lat, lng] });
const c = (level: Congestion['level']): Congestion => ({ level, source: 'demo', observedAt: 0 });

export function route(id: string, opts: { duration: number; transfers?: number; walk?: number; congestion?: (Congestion['level'] | null)[] }): Route {
  const levels = opts.congestion ?? [2];
  const a = P('A', 37.5, 127.0);
  const b = P('B', 37.51, 127.0);
  const legs: Leg[] = levels.map((level) => ({
    mode: 'SUBWAY',
    line: '테스트선',
    headsign: 'B',
    stops: 3,
    duration: 600,
    distance: 1000,
    from: a,
    to: b,
    path: [a.position, b.position] as LatLng[],
    congestion: level === null ? null : c(level),
  }));
  return { id, legs, duration: opts.duration, transfers: opts.transfers ?? 0, walkDistance: opts.walk ?? 300, source: 'demo' };
}
