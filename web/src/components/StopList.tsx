import { Fragment, type CSSProperties } from 'react';
import type { Stop, StopPosition } from '../domain/stopProgress';

const SOURCE = { train: '열차 위치 기준', gps: 'GPS 기준' };

/** In words: at a stop, or between which two. */
export const whereText = (stops: Stop[], at: StopPosition) => {
  const next = stops[at.reached + 1];
  return at.stopped || !next ? stops[at.reached]!.name : `${stops[at.reached]!.name} → ${next.name} 사이`;
};

/** The stops of a ride. Passed ones are folded away, so the list starts at where the user is: at a stop, or on the road after one. */
export function StopList({ stops, at, hint, color }: { stops: Stop[]; at: StopPosition | null; hint: string; color?: string }) {
  const last = stops.length - 1;
  const next = at ? (at.stopped ? at.reached : at.reached + 1) : 0;
  const between = !!at && !at.stopped && at.reached < last;
  /** Folded away. The stop just left stays, to show the stretch the user is on. */
  const folded = at?.reached ?? 0;
  const row = (i: number) => {
    const now = !!at && i === next;
    const tag = i === last ? '하차' : now ? (at!.stopped ? '현재' : '다음') : i === 0 ? '승차' : '';
    return (
      <Fragment key={i}>
      {between && i === next && <li className="between">현재 이 사이에 있습니다</li>}
      <li className={`${i < next ? 'passed' : ''} ${now ? 'now' : ''} ${i === last ? 'alight' : ''}`} aria-current={now ? 'step' : undefined}>
        <span>{stops[i]!.name}</span>
        {now && i === last ? <b>{at!.stopped ? '현재 · 하차' : '다음 · 하차'}</b> : tag && <b>{tag}</b>}
      </li>
      </Fragment>
    );
  };
  const ids = stops.map((_, i) => i);
  return (
    <div className="stops" style={{ '--line': color } as CSSProperties}>
      {(at || hint) && <p className="muted">{at ? `남은 ${last - at.reached}정거장 · ${SOURCE[at.source]}` : hint}</p>}
      {folded > 0 && (
        <details>
          <summary>지난 {folded}개</summary>
          <ol>{ids.slice(0, folded).map(row)}</ol>
        </details>
      )}
      {/* Keyed so that moving on shows the top of the list again. */}
      <ol key={next} aria-label="정거장 목록">
        {ids.slice(folded).map(row)}
      </ol>
    </div>
  );
}
