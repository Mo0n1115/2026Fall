import { isExpress, lineName, turnsOff } from '../../domain/line';
import { updownCode } from '../../domain/trainChoice';
import { stationKey } from '../../domain/trainTracking';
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
    express?: boolean;
    seconds: number | null;
    message: string;
    code: string;
    trainNo?: string;
    receivedAt: number | null;
  }[];
}

/** Arrival codes meaning "about to arrive" (진입/도착/전역 출발·진입·도착). */
const IMMINENT = new Set(['0', '1', '3', '4', '5']);

/**
 * Pick the trains for this leg: same line, heading the leg's way.
 * The Seoul API writes the direction as "<terminal>행 - <next station>방면", so the most reliable
 * key is the leg's next station (second entry of ODsay's stop list). ODsay's `way` is used as a
 * fallback (it may be a terminal or a major station in that direction).
 * An express calls at fewer stations than its direction names, so for express rides up or down decides.
 * Trains that would not stop at the end of the ride are left out: an express on a local ride, and those
 * that turn off onto another arm of the line.
 * If the direction cannot be matched, return null rather than show trains going the other way.
 */
export function subwaySnapshot(leg: TransitLeg, payload: SubwayPayload, validForMs = 60_000): ArrivalSnapshot | null {
  const next = leg.stopNames?.[1] ? stationKey(leg.stopNames[1]) : '';
  const way = stationKey(leg.headsign);
  if (!next && !way) return null;
  const line = lineName(leg.line);
  const express = isExpress(leg.line);
  const updown = leg.wayCode === 1 ? '0' : leg.wayCode === 2 ? '1' : null;
  const towards = (t: SubwayPayload['trains'][number]) => {
    if ((t.express ?? isExpress(t.heading)) !== express || turnsOff(line, leg.to.name, t.terminal)) return false;
    if (express && updown) return updownCode(t.updown) === updown;
    const heading = stationKey(t.heading.replace(/\s+/g, ''));
    const [term = '', dir = ''] = heading.split('-');
    const nextStop = dir.replace(/방면$/, '');
    if (next) return nextStop === next;
    return nextStop === way || stationKey(t.terminal) === way || term.replace(/행$/, '') === way;
  };
  const trains = payload.trains.filter((t) => lineName(t.line) === line).filter(towards);
  if (!trains.length) return null;

  const eta = (t: SubwayPayload['trains'][number]) => (t.seconds !== null && t.receivedAt !== null ? t.receivedAt + t.seconds * 1000 : NaN);
  const rank = (t: SubwayPayload['trains'][number]) => {
    const e = eta(t);
    if (Number.isFinite(e)) return e;
    return IMMINENT.has(t.code) ? -Infinity : Infinity; // message-only: imminent first, unknown last
  };
  const vehicles = [...trains]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 4)
    .map((t, i) => ({
      id: `${i}`,
      arrivalAt: eta(t),
      message: [t.message, t.terminal && `${t.terminal}행`].filter(Boolean).join(' · '),
      trainNo: t.trainNo || undefined,
      updown: t.updown || undefined,
      terminal: t.terminal || undefined,
    }));
  return { source: 'realtime', observedAt: payload.observedAt, validForMs, vehicles };
}
