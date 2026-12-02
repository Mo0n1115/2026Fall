import { stationKey } from './trainTracking';
import type { Congestion, TransitLeg } from './types';

/**
 * Seoul Metro congestion statistics (서울교통공사_지하철혼잡도정보, lines 1–8):
 * % of capacity per station, direction, day type and 30-minute slot (05:30–00:30).
 * Seoul Metro counts 160 passengers per car as 100%; with 54 seats, about 34% means every seat is taken.
 */
export interface CongestionTable {
  source: string;
  basis: string;
  days: string[];
  slots: string[];
  /** "2호선|강남" → station number */
  stations: Record<string, number>;
  /** "2호선|강남|내선" → values for days × slots */
  values: Record<string, (number | null)[]>;
}

/** Load thresholds (% of capacity) → 1 여유 · 2 보통 · 3 혼잡 · 4 매우 혼잡. */
export const SEATS_FULL_PERCENT = 34;
export function levelFromPercent(p: number): Congestion['level'] {
  if (p <= SEATS_FULL_PERCENT) return 1;
  if (p <= 80) return 2;
  if (p <= 130) return 3;
  return 4;
}

/**
 * Direction whose station numbers increase along the line. Checked against the data's
 * peak pattern (e.g. 사당 4호선 상선, toward the city centre, peaks in the morning).
 */
const INCREASING: Record<string, string> = { '1호선': '상선', '2호선': '외선' };
const OPPOSITE: Record<string, string> = { 상선: '하선', 하선: '상선', 내선: '외선', 외선: '내선' };

const KST = 9 * 3600_000;
export function dayIndex(t: number): number {
  const wd = new Date(t + KST).getUTCDay();
  return wd === 0 ? 2 : wd === 6 ? 1 : 0; // 평일, 토요일, 일요일 (public holidays are not distinguished)
}
/** Slot "5시30분" = 05:30–06:00 … "00시30분" = 00:30–01:00; null outside service hours. */
export function slotIndex(t: number): number | null {
  const d = new Date(t + KST);
  let m = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (m < 60) m += 1440;
  const i = Math.floor((m - 330) / 30);
  return i >= 0 && i < 39 ? i : null;
}

const lineKey = (line: string) => line.replace(/\s+/g, '').replace(/^수도권/, '');

/** Index "line|stationKey" → station name as written in the table. */
function nameIndex(table: CongestionTable): Map<string, string> {
  const cached = indexCache.get(table);
  if (cached) return cached;
  const idx = new Map<string, string>();
  for (const [k, no] of Object.entries(table.stations)) {
    const [line, name] = k.split('|') as [string, string];
    const key = `${line}|${stationKey(name)}`;
    const prev = idx.get(key);
    if (!prev || (table.stations[`${line}|${prev}`]! >= 9000 && no < 9000)) idx.set(key, name);
  }
  indexCache.set(table, idx);
  return idx;
}
const indexCache = new WeakMap<CongestionTable, Map<string, string>>();

/**
 * Average statistical load while riding this leg, sampling each station the train leaves
 * at the time it is expected there. Null if the line/stations are not in the table or fewer
 * than half of them have data.
 */
export function legStatistic(leg: TransitLeg, startAt: number, table: CongestionTable): Congestion | null {
  const line = lineKey(leg.line);
  const idx = nameIndex(table);
  const names = (leg.stopNames?.length ? leg.stopNames : [leg.from.name, leg.to.name]).map((n) => idx.get(`${line}|${stationKey(n)}`) ?? null);
  // Direction from the first two consecutive known stations.
  let dir: string | null = null;
  for (let i = 0; i + 1 < names.length && !dir; i++) {
    const a = names[i], b = names[i + 1];
    if (!a || !b) continue;
    const diff = table.stations[`${line}|${b}`]! - table.stations[`${line}|${a}`]!;
    if (!diff) continue;
    const up = line === '2호선' && Math.abs(diff) > 30 ? diff < 0 : diff > 0; // line 2 loop wrap
    const inc = INCREASING[line] ?? '하선';
    dir = up ? inc : OPPOSITE[inc]!;
  }
  if (!dir) return null;

  const day = dayIndex(startAt);
  const legs = names.length - 1;
  const per = legs > 0 ? (leg.duration * 1000) / legs : 0;
  const samples: number[] = [];
  let first: number | null = null;
  for (let i = 0; i < legs; i++) {
    const name = names[i];
    const slot = slotIndex(startAt + i * per);
    if (i === 0) first = slot;
    if (!name || slot === null) continue;
    const v = table.values[`${line}|${name}|${dir}`]?.[day * table.slots.length + slot];
    if (typeof v === 'number') samples.push(v);
  }
  if (!samples.length || samples.length < legs / 2) return null;
  const percent = Math.round(samples.reduce((s, v) => s + v, 0) / samples.length);
  return {
    level: levelFromPercent(percent),
    source: 'statistic',
    observedAt: startAt,
    percent,
    basis: `${table.days[day]} ${first !== null ? table.slots[first] : ''} 통계`.replace('  ', ' '),
  };
}
