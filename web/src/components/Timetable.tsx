import { Icon } from './Icon';
import { useState } from 'react';
import { byHourAndDay, departures, endName, findStationId, usualEnd, searchName, serviceNow, type DayKind, type Departure } from '../domain/timetable';
import type { TransitLeg } from '../domain/types';

const DAYS: [DayKind, string, string][] = [['weekday', '01', '평일'], ['saturday', '02', '토'], ['holiday', '03', '일·공휴일']];
const WAYS = [['U', '상행·내선'], ['D', '하행·외선']] as const;
const cache = new Map<string, Promise<unknown>>(); // this visit only

async function rows(url: string): Promise<Record<string, unknown>[]> {
  let hit = cache.get(url);
  if (!hit) {
    hit = fetch(url).then(async (res) => {
      const body = (await res.json()) as { rows?: unknown; upstreamError?: string };
      if (!res.ok || body.upstreamError || !Array.isArray(body.rows)) throw new Error('timetable');
      return body.rows;
    });
    cache.set(url, hit);
    hit.catch(() => cache.delete(url));
  }
  return hit as Promise<Record<string, unknown>[]>;
}

/** `own` collects whether Seoul Metro's table answered, for the source line. */
async function load(apiBase: string, leg: TransitLeg, day: string, way: string, sources: Set<string>): Promise<Departure[] | 'no-station'> {
  // Lines 1–9 come from Seoul Metro's own table, which names every destination; others from TAGO.
  const seoul = /^(?:수도권\s*)?([1-9])호선/.exec(leg.line)?.[1];
  if (seoul) {
    const own = await rows(`${apiBase}/timetable?line=${seoul}&name=${encodeURIComponent(searchName(leg.from.name))}&day=${day}&dir=${way}`).catch(() => []);
    if (own.length) {
      sources.add('서울교통공사(2026-09-01 기준)');
      return departures(own);
    }
  }
  const found = await rows(`${apiBase}/timetable?station=${encodeURIComponent(searchName(leg.from.name))}`);
  const id = findStationId(found, leg.from.name, leg.line);
  if (id) {
    sources.add('국토교통부(TAGO)');
    return departures(await rows(`${apiBase}/timetable?stationId=${id}&day=${day}&dir=${way}`));
  }
  return 'no-station';
}

/** Opens the table at the next departure, without moving the panel around it. */
const showNext = (box: HTMLDivElement | null) => {
  const next = box?.querySelector<HTMLElement>('.time.next');
  if (!box || !next) return;
  // To the top of the hour, so the three days start level; to the departure itself only if that hides it.
  const row = next.closest('tr')!.getBoundingClientRect().top;
  const at = next.getBoundingClientRect().top;
  box.scrollTop += (at - row < 200 ? row : at) - box.getBoundingClientRect().top - 30;
};

/** The boarding station's timetable, fetched only when opened: hours down, days across. */
export function Timetable({ apiBase, leg, now }: { apiBase: string; leg: TransitLeg; now: number }) {
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<'U' | 'D'>(leg.wayCode === 2 ? 'D' : 'U');
  const [state, setState] = useState<{ key: string; lists?: Departure[][] | 'no-station' | 'failed'; source?: string }>({ key: '' });
  const today = serviceNow(now);
  const keyOf = (w: string) => `${leg.line}:${leg.from.name}:${w}`;

  const show = (w: 'U' | 'D') => {
    const k = keyOf(w);
    setOpen(true);
    setWay(w);
    setState({ key: k });
    const sources = new Set<string>();
    Promise.all(DAYS.map(([, code]) => load(apiBase, leg, code, w, sources)))
      .then((all) => (all.some((l) => l === 'no-station') ? ('no-station' as const) : (all as Departure[][])))
      .catch(() => 'failed' as const)
      .then((lists) => setState((s) => (s.key === k ? { key: k, lists, source: [...sources].join(', ') } : s)));
  };

  if (!open || state.key !== keyOf(way))
    return (
      <button className="row-button" onClick={() => show(way)}>
        <Icon name="clock" /> {leg.from.name} 시간표 <Icon name="chevron" size={16} />
      </button>
    );
  const lists = Array.isArray(state.lists) ? state.lists : null;
  const todayColumn = DAYS.findIndex(([k]) => k === today.day);
  const unnamed = !!lists && lists.some((l) => l.length > 0) && !lists.flat().some((d) => d.end);
  const usual = usualEnd(lists?.flat() ?? []);
  return (
    <div className="timetable">
      <p className="timetable-head">
        <b>{leg.from.name} 시간표</b>
        <button className="icon-button" aria-label="시간표 닫기" onClick={() => setOpen(false)}>
          <Icon name="close" />
        </button>
      </p>
      <p className="segmented">
        {WAYS.map(([k, label]) => (
          <button key={k} className={k === way ? 'on' : ''} aria-pressed={k === way} onClick={() => show(k)}>
            {label}
          </button>
        ))}
      </p>
      {state.lists === 'failed' ? (
        <p className="muted">
          시간표를 불러오지 못했습니다{' '}
          <button className="ghost small" onClick={() => show(way)}>
            다시
          </button>
        </p>
      ) : state.lists === 'no-station' ? (
        <p className="muted">이 역의 시간표는 제공되지 않습니다</p>
      ) : !lists ? (
        <p className="muted">불러오는 중…</p>
      ) : lists.every((l) => l.length === 0) ? (
        <p className="muted">운행하는 열차가 없습니다</p>
      ) : (
        <div className="times-scroll" ref={showNext}>
          <table className="times grid">
            <caption className="sr-only">{leg.from.name} 시간표</caption>
            <thead>
              <tr>
                <th scope="col">시</th>
                {DAYS.map(([k, , label]) => (
                  <th scope="col" key={k} className={k === today.day ? 'today' : ''}>
                    {label}
                    {k === today.day && <span className="sr-only"> (오늘)</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byHourAndDay(lists, todayColumn, today.minute).map((row) => (
                <tr key={row.hour}>
                  <th scope="row">{row.hour % 24}</th>
                  {row.days.map((times, column) => (
                    <td key={column} className={column === todayColumn ? 'today' : ''}>
                      {times.map((d, i) => (
                        <span key={i} className={`time ${d.past ? 'past' : ''} ${d.next ? 'next' : ''} ${d.end.startsWith('급행 ') ? 'express' : ''}`}>
                          <b>{d.time.slice(3)}</b>
                          {d.end && endName(d) !== usual && <small>{endName(d)}</small>}
                          <span className="sr-only">
                            {d.end.startsWith('급행 ') ? ' 급행' : ''}
                            {d.end && endName(d) === usual ? ` ${usual}행` : ''}
                          </span>
                        </span>
                      ))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {usual && (
        <p className="fine">
          행선지 표시가 없으면 <b>{usual}</b>행입니다{lists!.flat().some((d) => d.end.startsWith('급행 ')) && <>. <b className="express-mark">빨간 숫자</b>는 급행입니다.</>}
        </p>
      )}
      {unnamed && <p className="fine">이 노선은 시간표에 행선지가 없습니다. 열차의 행선지 표시를 확인해 주세요.</p>}
      <p className="fine">실시간 정보가 아닙니다. 임시공휴일과 명절에는 일·공휴일 칸을 봐 주세요.{state.source && ` (출처: ${state.source})`}</p>
    </div>
  );
}
