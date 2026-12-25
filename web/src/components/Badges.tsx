import { arrivalState } from '../domain/arrivals';
import { BusName } from './BusName';
import { congestionLabel } from '../domain/recommend';
import type { ArrivalSnapshot, Congestion, Vehicle } from '../domain/types';

const SOURCE_MARK: Partial<Record<Congestion['source'], string>> = { demo: '예시', statistic: '통계' };

export function CongestionBadge({ level, source, partial, title }: { level: number | null; source?: Congestion['source'] | null; partial?: boolean; title?: string }) {
  const tone = level === null ? 'unknown' : level === 0 || level < 1.75 ? 'calm' : level < 2.5 ? 'normal' : 'busy';
  const mark = level !== null && level !== 0 && source ? SOURCE_MARK[source] : undefined;
  return (
    <span className={`badge crowd ${tone}`} title={title}>
      {congestionLabel(level)}
      {mark && <small> {mark}</small>}
      {partial && <small> · 일부 구간</small>}
    </span>
  );
}

/** How full one arriving bus is. Seat buses report the seats left instead, which stand by the time. */
export function BusCrowd({ vehicle: v }: { vehicle: Vehicle }) {
  // Without a time there may be no bus at all (운행종료).
  if (!v.crowd && (v.full || v.seats !== undefined || !Number.isFinite(v.arrivalAt))) return null;
  return <CongestionBadge level={v.crowd ?? null} source="realtime" title="이 버스의 혼잡도" />;
}
/** Arriving buses each show their own crowding, so one badge for the ride would only repeat the first. */
export const crowdPerBus = (snapshot: ArrivalSnapshot | null | undefined) => snapshot?.source === 'realtime' && !!snapshot.vehicles[0]?.route;

/** `crowd` adds how full the bus is; nothing for trains. */
export function ArrivalText({ snapshot, index, now, bare, crowd }: { snapshot: ArrivalSnapshot | null | undefined; index: number; now: number; bare?: boolean; crowd?: boolean }) {
  const s = arrivalState(snapshot, index, now);
  const v = snapshot?.vehicles[index];
  const extras = v ? [v.full ? '만차' : v.seats !== undefined ? `잔여 ${v.seats}석` : '', v.last ? '막차' : ''].filter(Boolean) : [];
  return (
    <span className={`arrival ${s.kind}`} aria-live="off">
      {/* Buses carry their number; `bare` is for places that already show it. */}
      {!bare && v?.route ? (
        <>
          <BusName route={v.route} kind={v.kind} lowFloor={v.lowFloor} />{' '}
        </>
      ) : (
        !bare && v?.label && <b className="arrival-label">{v.label} </b>
      )}
      <span className="time">{s.text}</span>
      {extras.length > 0 && s.kind !== 'unknown' && <small> · {extras.join(' · ')}</small>}
      {snapshot?.source === 'demo' && s.kind !== 'unknown' && <small className="demo-mark"> 예시</small>}
      {crowd && v && crowdPerBus(snapshot) && s.kind !== 'unknown' && s.kind !== 'stale' && (
        <>
          {' '}
          <BusCrowd vehicle={v} />
        </>
      )}
    </span>
  );
}

/** Crowding of the next vehicle when the operator reports it, otherwise the route's (demo) estimate. */
export function LiveCongestion({ snapshot, fallback }: { snapshot: ArrivalSnapshot | null | undefined; fallback: Congestion | null }) {
  const crowd = snapshot?.source === 'realtime' ? snapshot.vehicles[0]?.crowd : undefined;
  return crowd ? (
    <CongestionBadge level={crowd} source="realtime" title="지금 오는 차량" />
  ) : (
    <CongestionBadge level={fallback?.level ?? null} source={fallback?.source} title={fallback?.basis} />
  );
}
