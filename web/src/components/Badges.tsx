import { arrivalState } from '../domain/arrivals';
import { congestionLabel } from '../domain/recommend';
import type { ArrivalSnapshot, Congestion } from '../domain/types';

export function CongestionBadge({ level, source }: { level: number | null; source?: Congestion['source'] }) {
  const tone = level === null ? 'unknown' : level === 0 || level < 1.75 ? 'calm' : level < 2.5 ? 'normal' : 'busy';
  return (
    <span className={`badge crowd ${tone}`}>
      {congestionLabel(level)}
      {source === 'demo' && level !== null && <small> 예시</small>}
    </span>
  );
}

export function ArrivalText({ snapshot, index, now }: { snapshot: ArrivalSnapshot | null | undefined; index: number; now: number }) {
  const s = arrivalState(snapshot, index, now);
  const v = snapshot?.vehicles[index];
  const extras = v ? [v.full ? '만차' : v.seats !== undefined ? `잔여 ${v.seats}석` : '', v.last ? '막차' : ''].filter(Boolean) : [];
  return (
    <span className={`arrival ${s.kind}`} aria-live="off">
      {v?.label && <b className="arrival-label">{v.label} </b>}
      {s.text}
      {extras.length > 0 && s.kind !== 'unknown' && <small> · {extras.join(' · ')}</small>}
      {snapshot?.source === 'demo' && s.kind !== 'unknown' && <small className="demo-mark"> 예시</small>}
    </span>
  );
}

/** Crowding of the next vehicle when the operator reports it, otherwise the route's (demo) estimate. */
export function LiveCongestion({ snapshot, fallback }: { snapshot: ArrivalSnapshot | null | undefined; fallback: Congestion | null }) {
  const crowd = snapshot?.source === 'realtime' ? snapshot.vehicles[0]?.crowd : undefined;
  return crowd ? <CongestionBadge level={crowd} source="realtime" /> : <CongestionBadge level={fallback?.level ?? null} source={fallback?.source} />;
}
