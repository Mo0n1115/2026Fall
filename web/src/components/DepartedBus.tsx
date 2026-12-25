import { Icon } from './Icon';
import { useState } from 'react';
import { BusName } from './BusName';
import type { BusPayload } from '../data/realtime/bus';
import { busesOnLeg, type BusOnLeg } from '../domain/departed';
import type { LatLng, TransitLeg } from '../domain/types';

interface Props {
  apiBase: string;
  leg: TransitLeg;
  road?: LatLng[][];
  /** The rider's bus was not found by itself: this is what to do next. */
  ask?: boolean;
  /** Stops the rider has come: buses about as far come first. */
  near?: number;
  onPick(vehId: string, routeId?: string): void;
}

/** A bus that already left can still be chosen. Asked only on a tap: one arrivals and one position call per route. */
export function DepartedBus({ apiBase, leg, road, ask, near, onPick }: Props) {
  const [list, setList] = useState<(BusOnLeg & { route: string; routeId: string; kind?: string | null })[] | 'loading' | 'failed' | null>(null);
  const stops = leg.stopList;
  const stop = leg.busStop;
  if (!stop?.arsId || !stops) return null;

  const load = async () => {
    setList('loading');
    try {
      const get = async <T,>(path: string) => {
        const res = await fetch(`${apiBase}${path}`);
        const body = (await res.json()) as T & { upstreamError?: string };
        if (!res.ok || body.upstreamError) throw new Error('bus');
        return body;
      };
      const here = await get<BusPayload>(`/arrivals/bus?arsId=${stop.arsId}`);
      const names = new Set(stop.routeNames);
      const routes = here.routes.filter((r) => (stop.routeIds.includes(r.routeId) || names.has(r.routeName)) && r.stopOrder);
      if (!routes.length) throw new Error('route');
      const answers = await Promise.allSettled(
        routes.slice(0, 3).map(async (r) =>
          busesOnLeg((await get<{ rows: Record<string, unknown>[] }>(`/buspos?routeId=${r.routeId}`)).rows, stops, r.stopOrder!, Date.now(), road).map((b) => ({ ...b, route: r.routeName, routeId: r.routeId, kind: r.kind })),
        ),
      );
      const found = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []));
      if (answers.every((a) => a.status === 'rejected')) throw new Error('bus');
      setList(found.sort((a, b) => (near === undefined ? a.at - b.at : Math.abs(a.at - near) - Math.abs(b.at - near))));
    } catch {
      setList('failed');
    }
  };

  return (
    <div className="picker">
      {ask && list === null ? (
        <button className="primary" onClick={load}>
          탄 버스 고르기
        </button>
      ) : (
        <button className="row-button" onClick={load} disabled={list === 'loading'}>
          <Icon name="history" /> {list === null ? '이미 지나간 버스 고르기' : list === 'loading' ? '찾는 중…' : ask ? '버스 다시 찾기' : '지나간 버스 다시 찾기'} <Icon name="chevron" size={16} />
        </button>
      )}
      {list === 'failed' && <p className="muted">버스 위치를 불러오지 못했습니다</p>}
      {Array.isArray(list) && list.length === 0 && <p className="muted">이 구간에서 지나간 버스를 찾지 못했습니다</p>}
      {Array.isArray(list) &&
        list.map((b) => (
          <button key={b.vehId} className="ghost" onClick={() => onPick(b.vehId, b.routeId)}>
            <span>
              <BusName route={b.route} kind={b.kind} lowFloor={b.lowFloor} /> 탑승 <small className="muted">{b.plate}</small>
            </span>
            <span className="muted">
              {stops[b.at]!.name} {b.stopped ? '부근' : '지남'}
            </span>
          </button>
        ))}
    </div>
  );
}
