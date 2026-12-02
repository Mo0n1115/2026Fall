import { buildSteps } from '../domain/guidance';
import { SEATS_FULL_PERCENT } from '../domain/subwayCongestion';
import type { ArrivalSnapshot, Route, SeatingSnapshot } from '../domain/types';
import { ArrivalText, LiveCongestion } from './Badges';
import { CarGrid, SeatHint } from './Seating';

interface Props {
  route: Route;
  arrivals: Map<number, ArrivalSnapshot | null>;
  seating: Map<number, SeatingSnapshot | null>;
  now: number;
  onStart(): void;
  realRouteLink: string | null;
}

const icon = { walk: '🚶', transfer: '↔', board: '⬆', ride: '⬇', arrive: '⚑' } as const;

export function RouteDetail({ route, arrivals, seating, now, onStart, realRouteLink }: Props) {
  const steps = buildSteps(route);
  const firstRide = route.legs.findIndex((l) => l.mode !== 'WALK');
  return (
    <section className="detail" aria-label="선택한 경로">
      <div className="detail-actions">
        <button className="primary wide" onClick={onStart}>
          안내 시작
        </button>
        {realRouteLink && (
          <a className="ghost link-out" href={realRouteLink} target="_blank" rel="noopener noreferrer">
            카카오맵에서 실제 경로 보기 ↗
          </a>
        )}
      </div>
      <ol className="timeline">
        {steps.map((s, i) => {
          const leg = route.legs[s.legIndex]!;
          return (
            <li key={i} className={`step ${s.kind} ${leg.mode.toLowerCase()}`}>
              <span className="step-icon" aria-hidden="true">
                {icon[s.kind]}
              </span>
              <div className="step-body">
                <p className="step-title">{s.title}</p>
                {s.details.length > 0 && <p className="step-details">{s.details.join(' · ')}</p>}
                {s.kind === 'board' && leg.mode !== 'WALK' && (
                  <div className="step-extra">
                    <p className="facts">
                      <ArrivalText snapshot={arrivals.get(s.legIndex)} index={0} now={now} />
                      <span className="muted">
                        다음 <ArrivalText snapshot={arrivals.get(s.legIndex)} index={1} now={now} />
                      </span>
                      <LiveCongestion snapshot={arrivals.get(s.legIndex)} fallback={leg.congestion} />
                    </p>
                    {s.legIndex !== firstRide && arrivals.get(s.legIndex)?.source === 'realtime' && !!arrivals.get(s.legIndex)?.vehicles.length && (
                      <p className="fine">지금 기준 도착 정보 · 환승할 때는 다시 확인</p>
                    )}
                    {leg.mode === 'SUBWAY' && leg.congestion?.source === 'statistic' && leg.congestion.percent !== undefined && (
                      <p className="fine">
                        {leg.congestion.percent <= SEATS_FULL_PERCENT ? '💺 앉아 갈 가능성 높음' : '서서 갈 가능성 높음'} · 평균 {leg.congestion.percent}% ({leg.congestion.basis})
                      </p>
                    )}
                    {leg.mode === 'SUBWAY' && (
                      <details className="seats">
                        <summary>
                          <SeatHint snapshot={seating.get(s.legIndex)} />
                        </summary>
                        <CarGrid snapshot={seating.get(s.legIndex)} />
                        <p className="fine">일반석 기준 · 노약자석·임산부석 제외 · 착석 보장 아님</p>
                      </details>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
