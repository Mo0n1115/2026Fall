import type { CSSProperties } from 'react';
import type { Stop, StopPosition } from '../domain/stopProgress';

const SOURCE = { train: '열차 위치 기준', gps: 'GPS 기준' };

/** The stops of a ride. Passed ones are folded away, so the list starts at where the user is. */
export function StopList({ stops, at, hint, color }: { stops: Stop[]; at: StopPosition | null; hint: string; color?: string }) {
  const last = stops.length - 1;
  const passed = at ? (at.stopped ? at.reached : at.reached + 1) : 0;
  const row = (i: number) => {
    const now = !!at && i === passed;
    const tag = i === last ? '하차' : now ? (at!.stopped ? '현재' : '다음') : i === 0 ? '승차' : '';
    return (
      <li key={i} className={`${i < passed ? 'passed' : ''} ${now ? 'now' : ''} ${i === last ? 'alight' : ''}`} aria-current={now ? 'step' : undefined}>
        <span>{stops[i]!.name}</span>
        {now && i === last ? <b>{at!.stopped ? '현재 · 하차' : '다음 · 하차'}</b> : tag && <b>{tag}</b>}
      </li>
    );
  };
  const ids = stops.map((_, i) => i);
  return (
    <div className="stops" style={{ '--line': color } as CSSProperties}>
      {(at || hint) && <p className="muted">{at ? `남은 ${last - at.reached}정거장 · ${SOURCE[at.source]}` : hint}</p>}
      {passed > 0 && (
        <details>
          <summary>지난 {passed}개</summary>
          <ol>{ids.slice(0, passed).map(row)}</ol>
        </details>
      )}
      {/* Keyed so that moving on shows the top of the list again. */}
      <ol key={passed} aria-label="정거장 목록">
        {ids.slice(passed).map(row)}
      </ol>
    </div>
  );
}
