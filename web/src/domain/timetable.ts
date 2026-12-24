export type DayKind = 'weekday' | 'saturday' | 'holiday';

/** Fixed-date public holidays. Lunar and substitute holidays are not known: the user can switch tabs. */
const HOLIDAYS = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25'];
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
const lineKey = (s: string) => s.replace(/\s|수도권|(선|철도)$/g, '');

/** TAGO's station id for this station and line, from a keyword search; null when not certain. */
export function findStationId(rows: Row[], name: string, line: string): string | null {
  const hit = rows.filter((r) => str(r.subwayStationName) === name && lineKey(str(r.subwayRouteName)) === lineKey(line));
  return hit.length === 1 ? str(hit[0]!.subwayStationId) || null : null;
}

export interface Departure { time: string; minute: number; end: string }

/** TAGO timetable rows → departures in service-day order. Some rows name no last station; others sharing its id do. */
export function departures(rows: Row[]): Departure[] {
  const names = new Map(rows.filter((r) => str(r.endSubwayStationNm)).map((r) => [str(r.endSubwayStationId), str(r.endSubwayStationNm)]));
  return rows
    .flatMap((r) => {
      // The first station of a run has "0" for the time it does not have.
      const raw = [str(r.depTime), str(r.arrTime)].find((t) => t.length === 6);
      return raw
        ? [{ time: `${raw.slice(0, 2)}:${raw.slice(2, 4)}`, minute: minuteOf(raw), end: str(r.endSubwayStationNm) || names.get(str(r.endSubwayStationId)) || '' }]
        : [];
    })
    .sort((a, b) => a.minute - b.minute);
}
