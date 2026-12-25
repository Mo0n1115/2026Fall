import { Icon } from './Icon';
import { useCarChoice } from './useCarChoice';
import { bestCar, rankCars } from '../domain/seating';
import { SEATS_FULL_PERCENT } from '../domain/subwayCongestion';
import type { CarLoads, SeatingSnapshot, TransitLeg } from '../domain/types';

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

/** Usual load of every car, as bars that are full at 100 % of capacity, with the least crowded one marked. */
function CarLoadBars({ loads, best }: { loads: CarLoads; best: number | null }) {
  return (
    <div className="cars loads" role="list" aria-label="칸별 평균 혼잡도">
      {loads.cars.map((load, i) => (
        <div key={i} role="listitem" className={`car ${i + 1 === best ? 'best' : ''}`}>
          <span className="car-no">{i + 1}</span>
          <span className="car-meter" aria-hidden="true">
            <span style={{ height: `${Math.min(load, 100)}%` }} />
          </span>
          <span className="car-free">{load}</span>
          <span className="sr-only">
            {i + 1}호차 {load}%{i + 1 === best ? ', 추천' : ''}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The usually least crowded car and the door to wait at, or that the cars are alike. */
function CarAdvice({ apiBase, leg, loads }: { apiBase: string | null; leg: TransitLeg; loads: CarLoads }) {
  const { choice: best, shared, waiting } = useCarChoice(apiBase, leg);
  return (
    <>
      <p className="door-hint">
        <Icon name="train" size={16} />{' '}
        {waiting ? (
          <>덜 붐비는 칸을 고르고 있습니다</>
        ) : best ? (
          <>
            <strong>{best.door ?? `${best.car}호차`}</strong> {best.door && '문'} · 열차 평균보다 {loads.average - best.load}%p 덜 붐빕니다
          </>
        ) : (
          <>칸마다 붐비는 정도가 비슷합니다</>
        )}
      </p>
      {shared && (
        <p className="fine shared-car">
          <span>베타</span> 추천이 한 칸에 몰리지 않도록 덜 붐비는 칸으로 나눠 안내합니다
        </p>
      )}
      <details className="seats">
        <summary>칸별 혼잡도 보기</summary>
        <CarLoadBars loads={loads} best={waiting ? null : (best?.car ?? null)} />
        <p className="fine">
          정원 대비 %로 나타낸 {loads.basis} 통계{loads.partial ? '(일부 구간)' : ''}입니다. 오늘 열차와 다를 수 있습니다.
        </p>
      </details>
    </>
  );
}

/**
 * Where to board, from evidence only: statistical chance of a seat, the usually least crowded car
 * where cars are measured (line 4), the provider's fast transfer/exit door, and per-car seating only
 * when a (demo) source provides it. Nothing is invented for lines without per-car data.
 */
export function BoardingPosition({ apiBase, leg, transfer, snapshot }: { apiBase: string | null; leg: TransitLeg; /** Another ride follows this one. */ transfer: boolean; snapshot: SeatingSnapshot | null | undefined }) {
  const stat = leg.congestion?.source === 'statistic' && leg.congestion.percent !== undefined ? leg.congestion : null;
  return (
    <div className="boarding">
      {stat && (
        <p className="fine">
          <Icon name={stat.percent! <= SEATS_FULL_PERCENT ? 'seat' : 'walk'} size={16} /> {stat.percent! <= SEATS_FULL_PERCENT ? '앉아 갈 가능성이 높습니다' : '서서 갈 가능성이 높습니다'} · 평균 {stat.percent}% ({stat.basis})
        </p>
      )}
      {leg.carLoads && <CarAdvice apiBase={apiBase} leg={leg} loads={leg.carLoads} />}
      {leg.fastDoor && (
        <p className="door-hint">
          <Icon name="door" size={16} /> {transfer ? '빠른 환승' : '빠른 하차'} <strong>{leg.fastDoor}</strong>
        </p>
      )}
      {snapshot && (
        <details className="seats">
          <summary>
            <SeatHint snapshot={snapshot} />
          </summary>
          <CarGrid snapshot={snapshot} />
          <p className="fine">노약자석과 임산부석을 뺀 일반석 기준입니다. 앉을 수 있다고 보장하지는 않습니다.</p>
        </details>
      )}
    </div>
  );
}
