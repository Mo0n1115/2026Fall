import { useState } from 'react';
import { byHour, departures, findStationId, searchName, serviceNow, type DayKind, type Departure } from '../domain/timetable';
import type { TransitLeg } from '../domain/types';

const DAYS: [DayKind, string, string][] = [['weekday', '01', '평일'], ['saturday', '02', '토요일'], ['holiday', '03', '일·공휴일']];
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

async function load(apiBase: string, leg: TransitLeg, day: string, way: string): Promise<Departure[] | 'no-station'> {
  const found = await rows(`${apiBase}/timetable?station=${encodeURIComponent(searchName(leg.from.name))}`);
  const id = findStationId(found, leg.from.name, leg.line);
  if (id) return departures(await rows(`${apiBase}/timetable?stationId=${id}&day=${day}&dir=${way}`));
  return 'no-station';
}

/** Opens the table at the next departure, without moving the panel around it. */
const showNext = (box: HTMLDivElement | null) => {
  const next = box?.querySelector<HTMLElement>('.time.next');
  if (box && next) box.scrollTop = next.closest('tr')!.offsetTop - 30;
};

/** The boarding station's timetable, fetched only when opened. */
export function Timetable({ apiBase, leg, now }: { apiBase: string; leg: TransitLeg; now: number }) {
  const [open, setOpen] = useState(false);
  const [chosenDay, setDay] = useState<DayKind | null>(null);
  const [way, setWay] = useState<'U' | 'D'>(leg.wayCode === 2 ? 'D' : 'U');
  const [state, setState] = useState<{ key: string; list?: Departure[] | 'no-station' | 'failed' }>({ key: '' });
  const today = serviceNow(now);
  const day = chosenDay ?? today.day;
  const key = `${leg.line}:${leg.from.name}:${day}:${way}`;

  const show = (d: DayKind, w: 'U' | 'D') => {
    const k = `${leg.line}:${leg.from.name}:${d}:${w}`;
    setOpen(true);
    setDay(d);
    setWay(w);
    setState({ key: k });
    load(apiBase, leg, DAYS.find((x) => x[0] === d)![1], w)
      .catch(() => 'failed' as const)
      .then((list) => setState((s) => (s.key === k ? { key: k, list } : s)));
  };

  if (!open || state.key !== key)
    return (
      <button className="ghost small" onClick={() => show(day, way)}>
        🕘 {leg.from.name} 시간표
      </button>
    );
  const list = Array.isArray(state.list) ? state.list : null;
  return (
    <div className="timetable">
      <p className="timetable-head">
        <b>{leg.from.name} 시간표</b>
        <button className="ghost small" onClick={() => setOpen(false)}>
          닫기
        </button>
      </p>
      <p className="tabs">
        {DAYS.map(([k, , label]) => (
          <button key={k} className={`small ${k === day ? 'primary' : 'ghost'}`} aria-pressed={k === day} onClick={() => show(k, way)}>
            {label}
          </button>
        ))}
      </p>
      <p className="tabs">
        {WAYS.map(([k, label]) => (
          <button key={k} className={`small ${k === way ? 'primary' : 'ghost'}`} aria-pressed={k === way} onClick={() => show(day, k)}>
            {label}
          </button>
        ))}
      </p>
      {state.list === 'failed' ? (
        <p className="muted">
          시간표를 불러오지 못했어요{' '}
          <button className="ghost small" onClick={() => show(day, way)}>
            다시
          </button>
        </p>
      ) : state.list === 'no-station' ? (
        <p className="muted">이 역의 시간표는 제공되지 않아요</p>
      ) : !list ? (
        <p className="muted">불러오는 중…</p>
      ) : list.length === 0 ? (
        <p className="muted">이날 운행하는 열차가 없어요</p>
      ) : (
        <div className="times-scroll" ref={showNext}>
          <table className="times">
            <caption className="sr-only">{leg.from.name} 시간표</caption>
            <thead>
              <tr>
                <th scope="col">시</th>
                <th scope="col">{list.some((d) => d.end) ? '분 · 행선지' : '분'}</th>
              </tr>
            </thead>
            <tbody>
              {byHour(list, day === today.day ? today.minute : null).map((h) => (
                <tr key={h.hour}>
                  <th scope="row">{h.hour % 24}</th>
                  <td>
                    {h.times.map((d, i) => (
                      <span key={i} className={`time ${d.past ? 'past' : ''} ${d.next ? 'next' : ''}`}>
                        <b>{d.time.slice(3)}</b>
                        {d.end && <small>{d.end.replace(/\(.*?\)/, '')}</small>}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && list.length > 0 && !list.some((d) => d.end) && <p className="fine">이 노선은 시간표 자료에 행선지가 없어요 · 열차의 행선 표시를 확인하세요</p>}
      <p className="fine">출처: 국토교통부(TAGO) · 실시간 아님 · 임시공휴일·명절은 탭을 직접 골라 주세요</p>
    </div>
  );
}
