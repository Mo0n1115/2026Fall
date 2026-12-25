import { Icon } from './Icon';
import { bestCar, rankCars } from '../domain/seating';
import { SEATS_FULL_PERCENT } from '../domain/subwayCongestion';
import type { SeatingSnapshot, TransitLeg } from '../domain/types';

export function SeatHint({ snapshot }: { snapshot: SeatingSnapshot | null | undefined }) {
  if (!snapshot) return <span className="muted">좌석 정보 없음</span>;
  const best = bestCar(snapshot.cars);
  if (!best) return <span className="muted">빈 일반석 없음</span>;
  return (
    <span className="seat-hint">
      <Icon name="seat" size={16} /> <strong>{best.door}</strong> 문 · {best.car}호차 · 빈자리 {best.freeSeats}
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

/**
 * Where to board, from evidence only: statistical chance of a seat, the provider's fast
 * transfer/exit door, and per-car seating only when a (demo) source provides it.
 * No real per-car seat data is publicly available, so none is invented for real routes.
 */
export function BoardingPosition({ leg, snapshot }: { leg: TransitLeg; snapshot: SeatingSnapshot | null | undefined }) {
  const stat = leg.congestion?.source === 'statistic' && leg.congestion.percent !== undefined ? leg.congestion : null;
  return (
    <div className="boarding">
      {stat && (
        <p className="fine">
          <Icon name={stat.percent! <= SEATS_FULL_PERCENT ? 'seat' : 'walk'} size={16} /> {stat.percent! <= SEATS_FULL_PERCENT ? '앉아 갈 가능성 높음' : '서서 갈 가능성 높음'} · 평균 {stat.percent}% ({stat.basis})
        </p>
      )}
      {leg.fastDoor && (
        <p className="door-hint">
          <Icon name="door" size={16} /> <strong>{leg.fastDoor}</strong> 문 · {leg.to.name}에서 환승·하차가 빨라요
        </p>
      )}
      {snapshot && (
        <details className="seats">
          <summary>
            <SeatHint snapshot={snapshot} />
          </summary>
          <CarGrid snapshot={snapshot} />
          <p className="fine">일반석 기준 · 노약자석·임산부석 제외 · 착석 보장 아님</p>
        </details>
      )}
    </div>
  );
}
