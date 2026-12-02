import { bestCar, rankCars } from '../domain/seating';
import type { SeatingSnapshot } from '../domain/types';

export function SeatHint({ snapshot }: { snapshot: SeatingSnapshot | null | undefined }) {
  if (!snapshot) return <span className="muted">좌석 정보 없음</span>;
  const best = bestCar(snapshot.cars);
  if (!best) return <span className="muted">빈 일반석 없음</span>;
  return (
    <span className="seat-hint">
      💺 <strong>{best.door}</strong> 문 · {best.car}호차 · 빈자리 {best.freeSeats}
      {snapshot.source === 'demo' && <small className="demo-mark"> 예시</small>}
    </span>
  );
}

/** Per-car view, in train order, with the recommended car marked in text as well as colour. */
export function CarGrid({ snapshot }: { snapshot: SeatingSnapshot | null | undefined }) {
  const ranked = rankCars(snapshot?.cars);
  if (!ranked.length) return null;
  const best = bestCar(snapshot?.cars);
  const max = Math.max(...ranked.map((c) => c.freeSeats), 1);
  return (
    <div className="cars" role="list" aria-label="칸별 빈 일반석">
      {[...ranked]
        .sort((a, b) => a.car - b.car)
        .map((c) => (
          <div key={c.car} role="listitem" className={`car ${c.car === best?.car ? 'best' : ''}`}>
            <span className="car-no">{c.car}</span>
            <span className="car-meter" aria-hidden="true">
              <span style={{ height: `${(c.freeSeats / max) * 100}%` }} />
            </span>
            <span className="car-free">{c.freeSeats}</span>
            <span className="sr-only">
              {c.car}호차 빈자리 {c.freeSeats}, 서 있는 승객 {c.standing}명{c.car === best?.car ? ', 추천' : ''}
            </span>
          </div>
        ))}
    </div>
  );
}
