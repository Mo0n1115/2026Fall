import { turnsOff } from './line';
import { stationKey, type TrainFix } from './trainTracking';
import type { TransitLeg, Vehicle } from './types';

export interface TrainChoice { trainNo: string; where: string; terminal: string; short: boolean; express?: boolean; turnsOff?: boolean }

/** Arrival rows say 상행/내선 or 하행/외선; position rows '0' or '1'. */
export const updownCode = (word: string | undefined) => (/상행|내선/.test(word ?? '') ? '0' : /하행|외선/.test(word ?? '') ? '1' : null);

/** True when the train ends before the station the rider is going to. */
export function endsShort(leg: TransitLeg, terminal: string): boolean {
  const names = (leg.stopNames ?? []).map(stationKey);
  const at = names.indexOf(stationKey(terminal.replace(/행$/, '')));
  return at >= 0 && at < names.length - 1;
}

/**
 * Trains the rider may be on: those listed as arriving at the boarding station, then those already
 * between it and the alighting station going the same way. Without a known direction the second
 * group is left out, as half of it would be going the other way.
 */
export function trainChoices(leg: TransitLeg, arriving: Vehicle[], positions: (TrainFix & { updown?: string; terminal?: string; express?: boolean })[], wayCode?: number): TrainChoice[] {
  // From the arrivals if any, else from the route's direction (1 up, 2 down).
  const way = arriving.map((v) => updownCode(v.updown)).find((w) => w !== null) ?? (wayCode === 1 ? '0' : wayCode === 2 ? '1' : null);
  const out: TrainChoice[] = arriving.flatMap((v) =>
    v.trainNo ? [{ trainNo: v.trainNo, where: v.message ?? '도착 예정', terminal: v.terminal ?? '', short: endsShort(leg, v.terminal ?? '') }] : [],
  );
  const names = (leg.stopNames ?? []).map(stationKey);
  for (const t of positions) {
    const at = names.indexOf(stationKey(t.station));
    if (way === null || t.updown !== way || at < 0 || at >= names.length - 1) continue;
    if (out.some((o) => o.trainNo === t.trainNo)) continue;
    const state = { '0': '진입', '1': '도착', '2': '출발', '3': '전역 출발' }[t.status] ?? '';
    out.push({ trainNo: t.trainNo, where: `지금 ${t.station} ${state}`.trim(), terminal: t.terminal ?? '', short: endsShort(leg, t.terminal ?? ''), ...(t.express ? { express: true } : {}), ...(turnsOff(leg.line, leg.to.name, t.terminal ?? '') ? { turnsOff: true } : {}) });
  }
  return out;
}
