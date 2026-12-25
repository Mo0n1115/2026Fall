import type { TransitLeg } from './types';

/** A position row from /api/position/subway (see server/subwayPosition.ts). */
export interface TrainFix {
  trainNo: string;
  station: string;
  /** '0' 진입, '1' 도착, '2' 출발, '3' 전역출발 */
  status: string;
  receivedAt: number | null;
}

/** `reached`: index of the last stop the train got to; `stopped`: it is there now. */
type Where = { reached: number; stopped: boolean };

export type TrainProgress =
  | ({ kind: 'alight-now'; text: string } & Where)
  | ({ kind: 'alight-next'; text: string } & Where)
  | ({ kind: 'riding'; remaining: number; text: string } & Where)
  /** `passed`: it left the alighting station. */
  | { kind: 'elsewhere'; text: string; passed?: boolean };

/** Compare station names across providers: no spaces, no trailing 역, no parenthesised sub-name. */
export const stationKey = (s: string) => s.replace(/\s+/g, '').replace(/\(.*?\)/g, '').replace(/역$/, '');

const STATUS: Record<string, string> = { '0': '진입', '1': '도착', '2': '출발', '3': '전역 출발' };

/**
 * Where the boarded train is relative to the alighting station.
 * Status '2' (출발) means it left that station; '3' (전역출발) means it is heading to it.
 */
export function trainProgress(leg: TransitLeg, fix: TrainFix): TrainProgress {
  const names = (leg.stopNames?.length ? leg.stopNames : [leg.from.name, leg.to.name]).map(stationKey);
  const last = names.length - 1;
  const at = names.indexOf(stationKey(fix.station));
  const alight = leg.to.name.replace(/역$/, '');
  if (at < 0) return { kind: 'elsewhere', text: `현재 ${fix.station} · 아직 승차역에 도착하지 않았을 수 있습니다` };
  // Still on its way into the boarding station: nothing has been passed.
  if (at === 0 && (fix.status === '0' || fix.status === '3')) return { kind: 'elsewhere', text: `승차역 도착 전 · 현재 ${fix.station} ${STATUS[fix.status]}` };
  const next = fix.status === '2' ? at + 1 : at; // the next station the train will stop at
  if (at === last && (fix.status === '0' || fix.status === '1')) return { kind: 'alight-now', text: `${alight}역입니다. 지금 내리세요.`, reached: last, stopped: true };
  if (next > last) return { kind: 'elsewhere', text: `하차역(${alight})을 지났습니다`, passed: true };
  // Approaching a station ('0', '3') is not being there yet.
  const where = { reached: fix.status === '0' || fix.status === '3' ? at - 1 : at, stopped: fix.status === '1' };
  if (next === last) return { kind: 'alight-next', text: `다음 역인 ${alight}에서 내리세요`, ...where };
  const state = STATUS[fix.status] ? ` ${STATUS[fix.status]}` : '';
  const remaining = last - where.reached;
  return { kind: 'riding', remaining, text: `${fix.station}${state} · 하차까지 ${remaining}정거장`, ...where };
}

/** Longer than an express needs between two of its stops: after this it may be anywhere. */
const BETWEEN_STOPS_MS = 180_000;

/**
 * What a train that is at a station off this ride's list is doing, from where it was `last` seen on it,
 * `agoMs` ago. An express passes such stations between two of its stops; a local train is off the list
 * only after the last stop. The page does not look while it is hidden, so the last stop may be missed.
 */
export function offList(last: TrainProgress | null, now: TrainProgress, alight: string, express: boolean, agoMs: number): TrainProgress {
  if (!last || (last.kind === 'elsewhere' && !last.passed)) return now;
  const name = alight.replace(/역$/, '');
  if (last.kind === 'elsewhere' || last.kind === 'alight-now') return { kind: 'elsewhere', text: `하차역(${name})을 지났습니다`, passed: true };
  if (express && agoMs <= BETWEEN_STOPS_MS) return last;
  return { kind: 'elsewhere', text: `하차역(${name})에 도착했거나 지났을 수 있습니다. 안내 방송을 확인해 주세요.` };
}

/** Reports older than this say nothing about where the train is now (same limit as the server). */
export const OLD_REPORT_MS = 180_000;

/** Whether a station is on the list of this ride. */
export const onList = (leg: TransitLeg, station: string) => (leg.stopNames?.length ? leg.stopNames : [leg.from.name, leg.to.name]).some((n) => stationKey(n) === stationKey(station));
