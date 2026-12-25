import { Icon } from './Icon';
import { useState } from 'react';
import type { TransitLeg } from '../domain/types';
import { BusName } from './BusName';

interface Line { routeId: string; routeName: string; kind?: string | null; first: string | null; last: string | null; interval: number | null }

/** First bus, last bus and interval at the boarding stop, as a table. Seoul publishes no full bus timetable. */
export function BusInfo({ apiBase, leg }: { apiBase: string; leg: TransitLeg }) {
  const [lines, setLines] = useState<Line[] | 'loading' | 'failed' | null>(null);
  const stop = leg.busStop;
  if (!stop?.arsId) return null;

  const usable = (r: Line) => stop.routeIds.includes(r.routeId) || stop.routeNames.includes(r.routeName);

  const load = async () => {
    setLines('loading');
    try {
      const res = await fetch(`${apiBase}/timetable?arsId=${stop.arsId}`);
      const body = (await res.json()) as { rows?: Line[]; upstreamError?: string };
      if (!res.ok || body.upstreamError || !body.rows) throw new Error('bus');
      // Every route at the stop, the ones that go this leg's way first.
      setLines([...body.rows].sort((a, b) => Number(usable(b)) - Number(usable(a))));
    } catch {
      setLines('failed');
    }
  };

  if (lines === null || lines === 'loading')
    return (
      <button className="row-button" onClick={load} disabled={lines === 'loading'}>
        <Icon name="clock" /> {lines ? '불러오는 중…' : '버스 운행 시간'} <Icon name="chevron" size={16} />
      </button>
    );
  if (lines === 'failed' || !lines.length)
    return (
      <p className="muted">
        운행 시간을 불러오지 못했습니다{' '}
        <button className="ghost small" onClick={load}>
          다시
        </button>
      </p>
    );
  return (
    <div className="timetable">
      <table className="times">
        <caption>{leg.from.name} 버스 운행 시간</caption>
        <thead>
          <tr>
            <th scope="col">노선</th>
            <th scope="col">첫차</th>
            <th scope="col">막차</th>
            <th scope="col">배차</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.routeId} className={usable(l) ? 'usable' : undefined}>
              <th scope="row">
                <BusName route={l.routeName} kind={l.kind} />
                {usable(l) && <small className="usable-mark">이번 구간</small>}
              </th>
              <td>{l.first ?? '–'}</td>
              <td>{l.last ?? '–'}</td>
              <td>{l.interval ? `${l.interval}분` : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">서울시 버스만 볼 수 있습니다. 정류장별 전체 시간표는 공개되지 않습니다. (출처: 서울특별시)</p>
    </div>
  );
}
