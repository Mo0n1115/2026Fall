import { recommend, routeCrowding } from '../domain/recommend';
import { isTransit, type ArrivalSnapshot, type Route } from '../domain/types';
import { ArrivalText, CongestionBadge } from './Badges';
import { clock, meters, mins } from './format';
import { LegBar } from './LegBar';

interface Props {
  routes: Route[];
  extraMinutes: number;
  selectedId: string | null;
  departAt: number;
  arrivals: Map<number, ArrivalSnapshot | null>;
  now: number;
  onSelect(id: string): void;
  /** The trip starts later: what is arriving now does not matter. */
  later: boolean;
}

const waiting = (r: Route) => r.legs.reduce((s, l) => s + (isTransit(l) ? l.wait?.seconds ?? 0 : 0), 0);

export function RouteList({ routes, extraMinutes, selectedId, departAt, arrivals, now, onSelect, later }: Props) {
  const rec = recommend(routes, extraMinutes);
  if (!rec.fastest) return <p className="empty">이 구간은 예시 경로를 만들 수 없습니다. 200m~60km 거리로 골라 주세요.</p>;
  const fastest = rec.fastest;
  const tags = (r: Route) => [
    ...(r.id === rec.comfortable?.id ? [['comfort', '편하게'] as const] : []),
    ...(r.id === fastest.id ? [['fast', '가장 빠르게'] as const] : []),
  ];
  const ordered = [
    ...new Set([rec.comfortable, fastest, ...rec.ranked, ...[...routes].sort((a, b) => a.duration - b.duration)]),
  ].filter((r): r is Route => !!r);
  const featured = ordered.filter((r) => tags(r).length);
  const others = ordered.filter((r) => !tags(r).length);

  const card = (r: Route) => {
    const selected = r.id === selectedId;
    const firstTransit = r.legs.findIndex(isTransit);
    const first = r.legs[firstTransit];
    return (
      <li key={r.id}>
        <button className={`route-card ${selected ? 'selected' : ''} ${routes.length === 1 ? 'only' : ''}`} aria-pressed={selected} onClick={() => onSelect(r.id)}>
          <span className="route-tags">
            {tags(r).map(([k, label]) => (
              <span key={k} className={`tag ${k}`}>
                {label}
              </span>
            ))}
            <RouteCrowdingBadge route={r} />
          </span>
          <span className="route-time">
            <strong>{mins(r.duration)}</strong>분<span className="arrive">{clock(departAt + r.duration * 1000)} 도착</span>
          </span>
          <span className="route-meta">
            {r.duration > fastest.duration && <span>+{mins(r.duration - fastest.duration)}분</span>}
            <span>환승 {r.transfers}</span>
            <span>도보 {meters(r.walkDistance)}</span>
            {waiting(r) > 0 && <span>대기 약 {mins(waiting(r))}분 포함</span>}
          </span>
          <LegBar route={r} />
          {selected && !later && first && isTransit(first) && (
            <span className="route-next">
              {first.line} · {first.from.name} <ArrivalText snapshot={arrivals.get(firstTransit)} index={0} now={now} />
            </span>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="routes">
      {rec.comfortMiss === 'no-congestion-data' && (
        <p className="note">+{extraMinutes}분 안에서 혼잡도를 비교할 수 있는 경로가 없습니다. 추가 허용 시간을 늘려 보세요.</p>
      )}
      <ul className="route-list">{featured.map(card)}</ul>
      {others.length > 0 && (
        <details className="more">
          <summary>다른 경로 {others.length}개</summary>
          <ul className="route-list">{others.map(card)}</ul>
        </details>
      )}
    </div>
  );
}

function RouteCrowdingBadge({ route }: { route: Route }) {
  const c = routeCrowding(route);
  const bases = [...new Set(route.legs.flatMap((l) => (isTransit(l) && l.congestion?.basis ? [l.congestion.basis] : [])))];
  return <CongestionBadge level={c.level} source={c.source} partial={c.partial} title={bases.join(', ') || undefined} />;
}
