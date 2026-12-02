import type { ArrivalSnapshot, TransitLeg } from '../../domain/types';

/** Shape returned by /api/arrivals/subway (see server/subwayArrivals.ts). */
export interface SubwayPayload {
  station: string;
  observedAt: number;
  trains: {
    line: string;
    updown: string;
    heading: string;
    terminal: string;
    seconds: number | null;
    message: string;
    code: string;
    trainNo?: string;
    receivedAt: number | null;
  }[];
}

const norm = (s: string) => s.replace(/\s+/g, '').replace(/^수도권/, '').replace(/역$/, '');
/** Arrival codes meaning "about to arrive" (진입/도착/전역 출발·진입·도착). */
const IMMINENT = new Set(['0', '1', '3', '4', '5']);

/**
 * Pick the trains for this leg: same line, and heading toward the leg's direction (ODsay `way`).
 * If the direction cannot be matched, return null rather than show trains going the other way.
 */
export function subwaySnapshot(leg: TransitLeg, payload: SubwayPayload, validForMs = 60_000): ArrivalSnapshot | null {
  const way = norm(leg.headsign);
  if (!way) return null;
  const line = norm(leg.line);
  const trains = payload.trains
    .filter((t) => norm(t.line) === line)
    .filter((t) => norm(t.heading).includes(`${way}방면`) || norm(t.terminal) === way || norm(t.heading).startsWith(`${way}행`));
  if (!trains.length) return null;

  const eta = (t: SubwayPayload['trains'][number]) => (t.seconds !== null && t.receivedAt !== null ? t.receivedAt + t.seconds * 1000 : NaN);
  const rank = (t: SubwayPayload['trains'][number]) => {
    const e = eta(t);
    if (Number.isFinite(e)) return e;
    return IMMINENT.has(t.code) ? -Infinity : Infinity; // message-only: imminent first, unknown last
  };
  const vehicles = [...trains]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 2)
    .map((t, i) => ({
      id: `${i}`,
      arrivalAt: eta(t),
      message: [t.message, t.terminal && `${t.terminal}행`].filter(Boolean).join(' · '),
      trainNo: t.trainNo || undefined,
    }));
  return { source: 'realtime', observedAt: payload.observedAt, validForMs, vehicles };
}
