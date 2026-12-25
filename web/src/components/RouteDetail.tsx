import { Icon } from './Icon';
import type { CSSProperties } from 'react';
import { lineColor } from './LegBar';
import { buildSteps } from '../domain/guidance';
import { isTransit, type ArrivalSnapshot, type Route, type SeatingSnapshot } from '../domain/types';
import { ArrivalText, crowdPerBus, LiveCongestion } from './Badges';
import { BoardingPosition } from './Seating';

interface Props {
  route: Route;
  arrivals: Map<number, ArrivalSnapshot | null>;
  seating: Map<number, SeatingSnapshot | null>;
  now: number;
  realRouteLink: string | null;
  /** The trip starts later: what is arriving now does not matter. */
  later: boolean;
  /** Set for real routes only. */
  apiBase: string | null;
}

const icon = { walk: 'walk', transfer: 'transfer', ride: 'off', arrive: 'flag' } as const;

export function RouteDetail({ route, arrivals, seating, now, realRouteLink, later, apiBase }: Props) {
  const steps = buildSteps(route);
  const firstRide = route.legs.findIndex((l) => l.mode !== 'WALK');
  return (
    <section className="detail" aria-label="선택한 경로">
      <ol className="timeline">
        {steps.map((s, i) => {
          const leg = route.legs[s.legIndex]!;
          return (
            <li key={i} className={`step ${s.kind} ${leg.mode.toLowerCase()}`} style={{ '--line': lineColor(leg) } as CSSProperties}>
              <span className="step-icon" aria-hidden="true">
                <Icon name={s.kind === 'board' ? (leg.mode === 'BUS' ? 'bus' : 'train') : icon[s.kind]} size={18} />
              </span>
              <div className="step-body">
                <p className="step-title">{s.title}</p>
                {s.details.length > 0 && <p className="step-details">{s.details.join(' · ')}</p>}
                {s.kind === 'board' && leg.mode !== 'WALK' && (
                  <div className="step-extra">
                    <p className="facts">
                      {!later && <ArrivalText snapshot={arrivals.get(s.legIndex)} index={0} now={now} crowd />}
                      {arrivals.get(s.legIndex)?.vehicles[1] && (
                        <span className="muted">
                          다음 <ArrivalText snapshot={arrivals.get(s.legIndex)} index={1} now={now} crowd />
                        </span>
                      )}
                      {(later || !crowdPerBus(arrivals.get(s.legIndex))) && (leg.congestion || later || arrivals.get(s.legIndex)?.vehicles.length !== 0) && <LiveCongestion snapshot={arrivals.get(s.legIndex)} fallback={leg.congestion} />}
                    </p>
                    {s.legIndex !== firstRide && arrivals.get(s.legIndex)?.source === 'realtime' && !!arrivals.get(s.legIndex)?.vehicles.length && (
                      <p className="fine">지금 기준의 도착 정보입니다. 환승할 때 다시 확인해 주세요.</p>
                    )}
                    {leg.mode === 'BUS' && arrivals.get(s.legIndex)?.service?.map((line) => <p key={line} className="fine">{line}</p>)}
                    {leg.mode === 'SUBWAY' && <BoardingPosition apiBase={apiBase} leg={leg} transfer={route.legs.slice(s.legIndex + 1).some(isTransit)} snapshot={seating.get(s.legIndex)} />}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {realRouteLink && (
        <a className="ghost link-out" href={realRouteLink} target="_blank" rel="noopener noreferrer">
          카카오맵에서 실제 경로 보기 <Icon name="external" size={16} />
        </a>
      )}
    </section>
  );
}
