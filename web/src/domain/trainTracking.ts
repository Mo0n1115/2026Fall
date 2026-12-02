import type { TransitLeg } from './types';

/** A position row from /api/position/subway (see server/subwayPosition.ts). */
export interface TrainFix {
  trainNo: string;
  station: string;
  /** '0' 진입, '1' 도착, '2' 출발, '3' 전역출발 */
  status: string;
  receivedAt: number | null;
}

export type TrainProgress =
  | { kind: 'alight-now'; text: string }
  | { kind: 'alight-next'; text: string }
  | { kind: 'riding'; remaining: number; text: string }
  | { kind: 'elsewhere'; text: string };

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
  if (at < 0) return { kind: 'elsewhere', text: `열차 위치 ${fix.station} · 경로 밖` };
  const next = fix.status === '2' ? at + 1 : at; // the next station the train will stop at
  if (at === last && (fix.status === '0' || fix.status === '1')) return { kind: 'alight-now', text: `${alight} 도착 · 지금 내리세요` };
  if (next > last) return { kind: 'elsewhere', text: `하차역(${alight})을 지났어요` };
  if (next === last) return { kind: 'alight-next', text: `다음 역 ${alight}에서 내리세요` };
  const state = STATUS[fix.status] ? ` ${STATUS[fix.status]}` : '';
  return { kind: 'riding', remaining: last - at, text: `${fix.station}${state} · 하차까지 ${last - at}정거장` };
}
