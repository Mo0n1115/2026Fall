import type { GuideStep } from '../domain/guidance';
import type { ArrivalSnapshot, Route, SeatingSnapshot } from '../domain/types';
import type { GeoFix, GeoStatus } from '../hooks/useGeolocation';
import { ArrivalText, CongestionBadge } from './Badges';
import { CarGrid, SeatHint } from './Seating';

interface Props {
  route: Route;
  steps: GuideStep[];
  step: number;
  arrivals: Map<number, ArrivalSnapshot | null>;
  seating: Map<number, SeatingSnapshot | null>;
  now: number;
  geo: { status: GeoStatus; fix: GeoFix | null; active: boolean };
  hint: { advanceTo?: number; offRoute?: boolean; arrived?: boolean };
  onStep(i: number): void;
  onToggleGps(): void;
  onReroute(): void;
  onEnd(): void;
}

const kindLabel = { walk: '걷기', transfer: '환승', board: '승차', ride: '탑승 중', arrive: '도착' } as const;

function GpsLine({ geo, now }: { geo: Props['geo']; now: number }) {
  if (geo.status === 'denied') return <>위치 권한 거부됨 · 단계를 직접 넘겨 주세요</>;
  if (geo.status === 'unsupported') return <>이 브라우저는 위치를 지원하지 않아요</>;
  if (geo.status === 'off') return <>위치 꺼짐 · 수동 안내</>;
  if (geo.status === 'requesting' || !geo.fix) return <>위치 확인 중…</>;
  const age = Math.max(0, Math.round((now - geo.fix.timestamp) / 1000));
  return (
    <>
      {geo.status === 'unavailable' ? '신호 약함' : '위치 연결'} · ±{Math.round(geo.fix.accuracy)}m · {age < 5 ? '방금' : `${age}초 전`}
    </>
  );
}

export function GuidePanel(p: Props) {
  const s = p.steps[p.step]!;
  const leg = p.route.legs[s.legIndex]!;
  const next = p.steps[p.step + 1];
  const last = p.step === p.steps.length - 1;

  return (
    <section className="guide" aria-label="길 안내">
      <div className="guide-head">
        <span className={`kind ${s.kind}`}>{kindLabel[s.kind]}</span>
        <span className="muted">
          {p.step + 1} / {p.steps.length}
        </span>
      </div>
      <h2 className="guide-title" aria-live="polite">
        {s.title}
      </h2>
      {s.details.length > 0 && <p className="guide-details">{s.details.join(' · ')}</p>}

      {leg.mode !== 'WALK' && (s.kind === 'board' || s.kind === 'ride') && (
        <div className="guide-facts">
          {s.kind === 'board' && (
            <p className="big-arrival">
              <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={0} now={p.now} />
              <span className="muted">
                다음 <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={1} now={p.now} />
              </span>
            </p>
          )}
          <p className="facts">
            <CongestionBadge level={leg.congestion?.level ?? null} source={leg.congestion?.source} />
            {leg.mode === 'SUBWAY' && s.kind === 'board' && <SeatHint snapshot={p.seating.get(s.legIndex)} />}
          </p>
          {leg.mode === 'SUBWAY' && s.kind === 'board' && <CarGrid snapshot={p.seating.get(s.legIndex)} />}
        </div>
      )}

      {p.hint.arrived ? (
        <div className="hint ok" role="status">
          목적지 근처예요
          <button className="small" onClick={p.onEnd}>
            안내 종료
          </button>
        </div>
      ) : p.hint.offRoute ? (
        <div className="hint warn" role="alert">
          경로에서 벗어난 것 같아요
          <button className="small" onClick={p.onReroute}>
            여기서 다시 찾기
          </button>
        </div>
      ) : p.hint.advanceTo !== undefined ? (
        <div className="hint" role="status">
          위치상 ‘{p.steps[p.hint.advanceTo]!.title}’ 단계예요
          <button className="small" onClick={() => p.onStep(p.hint.advanceTo!)}>
            이동
          </button>
        </div>
      ) : null}

      {next && (
        <p className="guide-next">
          <span className="muted">다음</span> {next.title}
        </p>
      )}

      <div className="guide-actions">
        <button className="ghost" onClick={() => p.onStep(p.step - 1)} disabled={p.step === 0}>
          이전
        </button>
        <button className="primary" onClick={() => (last ? p.onEnd() : p.onStep(p.step + 1))}>
          {last ? '도착 완료' : '다음 단계'}
        </button>
      </div>
      <div className="guide-foot">
        <span className={`gps ${p.geo.status}`}>
          <GpsLine geo={p.geo} now={p.now} />
        </span>
        <span className="guide-foot-actions">
          <button className="ghost small" onClick={p.onToggleGps}>
            {p.geo.active ? '위치 끄기' : '위치 켜기'}
          </button>
          <button className="ghost small" onClick={p.onEnd}>
            종료
          </button>
        </span>
      </div>
    </section>
  );
}
