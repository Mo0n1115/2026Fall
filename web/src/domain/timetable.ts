import { lineName } from './line';

export type DayKind = 'weekday' | 'saturday' | 'holiday';

/** Fixed-date public holidays (5·1 and 7·17 since 2026). Lunar and substitute holidays are not known: the user can switch tabs. */
const HOLIDAYS = ['01-01', '03-01', '05-01', '05-05', '06-06', '07-17', '08-15', '10-03', '10-09', '12-25'];
/** Trains after midnight belong to the previous day's timetable until this hour. */
const DAY_STARTS = 3;

/** Which timetable runs now (Korea time), and the minute of that service day. */
export function serviceNow(now: number): { day: DayKind; minute: number } {
  const kst = new Date(now + (9 - DAY_STARTS) * 3600_000);
  const weekday = kst.getUTCDay();
  const day = weekday === 0 || HOLIDAYS.includes(kst.toISOString().slice(5, 10)) ? 'holiday' : weekday === 6 ? 'saturday' : 'weekday';
  return { day, minute: kst.getUTCHours() * 60 + kst.getUTCMinutes() + DAY_STARTS * 60 };
}

/** "05:30", "053000" or "000030" → minute of the service day; NaN when unreadable. */
export function minuteOf(time: string): number {
  const m = time.match(/^(\d{1,2}):?(\d{2})/);
  if (!m) return NaN;
  const h = Number(m[1]);
  return (h < DAY_STARTS ? h + 24 : h) * 60 + Number(m[2]);
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const lineKey = (s: string) => lineName(s).replace(/(선|철도)$/, '');
/** A station name without its closing 역: "서울역" → "서울". */
const bare = (s: string) => s.trim().replace(/(.)역$/, '$1');
/** TAGO adds a subtitle to many names, e.g. "충정로(경기대입구)"; either part may be the one in use. */
const aliases = (s: string) => [s.replace(/\(.*?\)/g, ''), ...(s.match(/\((.*?)\)/)?.slice(1) ?? [])].map(bare);
/** Stations of the same name in Busan, Daegu, Daejeon or Gwangju. */
const ELSEWHERE = /^MTR(BS|BG|DG|DJ|GJ)/;

/** What to search for: TAGO's keyword search also finds the longer spellings. */
export const searchName = (name: string) => bare(name.replace(/\(.*?\)/g, ''));

/** TAGO's station id for this station and line, from a keyword search; null when not certain. */
export function findStationId(rows: Row[], name: string, line: string): string | null {
  const wanted = aliases(name)[0]!;
  const sameLine = rows.filter((r) => !ELSEWHERE.test(str(r.subwayStationId)) && lineKey(str(r.subwayRouteName)) === lineKey(line));
  // The main name first: a subtitle may repeat another station's name.
  const main = sameLine.filter((r) => aliases(str(r.subwayStationName))[0] === wanted);
  const hit = main.length ? main : sameLine.filter((r) => aliases(str(r.subwayStationName)).includes(wanted));
  return hit.length === 1 ? str(hit[0]!.subwayStationId) || null : null;
}

/** Last stations TAGO gives only by id, each confirmed by its station search (2026-12-24). */
const UNNAMED_ENDS: Record<string, string> = {
  MTRS14405: '진접',
  MTRS14406: '오남',
  MTRS14443: '금정',
  MTRS14453: '안산',
  MTRS14456: '오이도',
};

export interface Departure { time: string; minute: number; end: string }

/** TAGO timetable rows → departures in service-day order. Some rows name no last station; others sharing its id do. */
export function departures(rows: Row[]): Departure[] {
  const names = new Map(rows.filter((r) => str(r.endSubwayStationNm)).map((r) => [str(r.endSubwayStationId), str(r.endSubwayStationNm)]));
  return rows
    .flatMap((r) => {
      // The first station of a run has "0" for the time it does not have.
      const raw = [str(r.depTime), str(r.arrTime)].find((t) => t.length === 6);
      return raw
        ? [{ time: `${raw.slice(0, 2)}:${raw.slice(2, 4)}`, minute: minuteOf(raw), end: str(r.endSubwayStationNm) || names.get(str(r.endSubwayStationId)) || UNNAMED_ENDS[str(r.endSubwayStationId)] || '' }]
        : [];
    })
    .sort((a, b) => a.minute - b.minute);
}

export interface HourRow { hour: number; times: (Departure & { past: boolean; next: boolean })[] }

/** Departures by hour, as station boards show them. `from` is the current service minute, or null on another day. */
export function byHour(list: Departure[], from: number | null): HourRow[] {
  const next = from === null ? -1 : list.findIndex((d) => d.minute >= from);
  const rows: HourRow[] = [];
  list.forEach((d, i) => {
    const hour = Math.floor(d.minute / 60);
    if (rows.at(-1)?.hour !== hour) rows.push({ hour, times: [] });
    rows.at(-1)!.times.push({ ...d, past: from !== null && d.minute < from, next: i === next });
  });
  return rows;
}

export interface GridRow { hour: number; days: HourRow['times'][] }

/** The hours of several days side by side; only today's column gets past and next marks. */
export function byHourAndDay(lists: Departure[][], today: number, minute: number): GridRow[] {
  const days = lists.map((list, i) => byHour(list, i === today ? minute : null));
  const hours = [...new Set(days.flatMap((d) => d.map((r) => r.hour)))].sort((a, b) => a - b);
  return hours.map((hour) => ({ hour, days: days.map((d) => d.find((r) => r.hour === hour)?.times ?? []) }));
}

/** A departure's destination apart from the express mark and TAGO's subtitle. */
export const endName = (d: Departure) => d.end.replace(/^급행 /, '').replace(/\(.*?\)/, '');

/** Where most trains of a table go: named once under it instead of on every departure. */
export function usualEnd(list: Departure[]): string {
  const count = new Map<string, number>();
  for (const d of list) if (d.end) count.set(endName(d), (count.get(endName(d)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
