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
  return (
    <span className={`arrival ${s.kind}`} aria-live="off">
      {s.text}
      {snapshot?.source === 'demo' && s.kind !== 'unknown' && <small className="demo-mark"> 예시</small>}
    </span>
  );
}
