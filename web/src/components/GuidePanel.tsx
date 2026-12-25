import { Icon } from './Icon';
import { endsShort } from '../domain/trainChoice';
import { TrainPicker } from './TrainPicker';
import { BusInfo } from './BusInfo';
import { remainingSeconds } from '../domain/eta';
import { BusName } from './BusName';
import { DepartedBus } from './DepartedBus';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { gpsStop, MAX_FIX_AGE_MS, type StopPosition } from '../domain/stopProgress';
import { StopList } from './StopList';
import { clock } from './format';
import { TopSlot } from './TopSlot';
import { Timetable } from './Timetable';
import { useBusFix } from '../hooks/useBusFix';
import { BUS_MAX_AGE_MS } from '../data/realtime/busPosition';
import { MAX_ACCURACY_M, type GuideStep } from '../domain/guidance';
import type { ArrivalSnapshot, LatLng, Route, SeatingSnapshot, TransitLeg } from '../domain/types';
import type { GeoFix, GeoStatus } from '../hooks/useGeolocation';
import type { Tracking } from '../hooks/useTrainTracking';
import { ArrivalText, BusCrowd, crowdPerBus, LiveCongestion } from './Badges';
import { lineColor } from './LegBar';
import { inkOn } from '../domain/lineColors';
import { isTransit } from '../domain/types';
import { RideAlertRow } from './RideAlertRow';
import type { RideAlert } from '../hooks/useRideAlert';
import { afterRide, alightRide, busMessage } from '../domain/rideAlert';
import { ExitDoors } from './ExitDoors';
import { BoardingPosition } from './Seating';

interface Props {
  /** The panel's header: the arrival time stays there, folded or not. */
  headSlot: HTMLElement | null;
  /** Says that some values are examples. */
  flag: ReactNode;
  route: Route;
  /** The real road or track of the ride being shown, when received. */
  road?: LatLng[][];
  steps: GuideStep[];
  step: number;
  arrivals: Map<number, ArrivalSnapshot | null>;
  seating: Map<number, SeatingSnapshot | null>;
  now: number;
  geo: { status: GeoStatus; fix: GeoFix | null; lost: boolean; active: boolean };
  /** The step shown before this one came up by itself. */
  movedFrom: number | null;
  hint: { advanceTo?: number; offRoute?: boolean; arrived?: boolean };
  /** Boarded-train tracking on the current subway ride, if a train was identified. */
  train: { tracking: Tracking; trainNo: string | null };
  /** Street geometry of the current walking step, when received. */
  walk: { loading: boolean; path?: { crossings: unknown[] } };
  /** Nearby signal badges are on the map. */
  signalsShown?: boolean;
  /** The provider refused: today's signal lookups are used up. */
  signalsLimited?: boolean;
  /** Why crosswalks on this step show no time. */
  signalWhy?: string[];
  /** Real routes only; '' turns the lookups off. */
  apiBase: string;
  onPickTrain(trainNo: string): void;
  onForgetTrain(): void;
  /** The bus the user says they are on. */
  busId: string | null;
  onPickBus(vehId: string, routeId?: string): void;
  onForgetBus(): void;
  /** Number plate of the bus, when it was found by position. */
  busFound: string | null;
  findingBus: boolean;
  onStep(i: number): void;
  onToggleGps(): void;
  alert: RideAlert | null;
  /** The vehicle a boarding alert is about, in words. */
  waitingFor: string | null;
  /** At the boarding step, or close to the stop. */
  nearBoarding: boolean;
  onReroute(): void;
  onEnd(): void;
}

const kindLabel = { walk: '걷기', transfer: '환승', board: '승차', ride: '탑승 중', arrive: '도착' } as const;

/** The last location is too old or too rough to use, and a better one is being looked for. */
const checking = (geo: Props['geo'], now: number) => geo.active && !geo.lost && (!geo.fix || now - geo.fix.timestamp > MAX_FIX_AGE_MS || geo.fix.accuracy > MAX_ACCURACY_M);
/** Why the stops do not show where the user is. */
const noPlace = (geo: Props['geo'], now: number) =>
  checking(geo, now) ? '현재 위치를 확인하는 중…'
  : !geo.fix || now - geo.fix.timestamp > MAX_FIX_AGE_MS ? '현재 위치를 확인하지 못했습니다'
  : geo.fix.accuracy > MAX_ACCURACY_M ? '현재 위치가 정확하지 않습니다'
  : '이 버스 경로에서 현재 위치를 찾지 못했습니다';

function GpsLine({ geo, now }: { geo: Props['geo']; now: number }) {
  if (geo.status === 'denied') return <>위치 권한이 꺼져 있습니다. 단계를 직접 넘겨 주세요.</>;
  if (geo.status === 'unsupported') return <>이 브라우저는 위치를 지원하지 않습니다. 단계를 직접 넘겨 주세요.</>;
  if (geo.status === 'off') return <>위치가 꺼져 있습니다. 단계를 직접 넘겨 주세요.</>;
  if (geo.status === 'requesting' || !geo.fix || checking(geo, now)) return <>위치 확인 중…</>;
  if (geo.fix.accuracy > MAX_ACCURACY_M) return <>위치가 정확하지 않습니다(±{Math.round(geo.fix.accuracy)}m). 단계를 직접 넘겨 주세요.</>;
  const age = Math.max(0, Math.round((now - geo.fix.timestamp) / 1000));
  return (
    <>
      {geo.status === 'unavailable' ? '신호 약함' : '위치 연결'} · ±{Math.round(geo.fix.accuracy)}m · {age < 5 ? '방금' : `${age}초 전`}
    </>
  );
}

function rideHint(leg: TransitLeg, p: Props) {
  const followed = !!alightRide(leg, '0');
  if (followed && (leg.mode === 'SUBWAY' ? p.train.trainNo : p.busId)) return leg.mode === 'BUS' && p.busFound !== null ? 'found' : 'alight';
  if (leg.mode === 'SUBWAY') return followed ? 'pick' : 'none';
  if (!leg.stopList) return 'none';
  if (followed) return p.findingBus && p.geo.active ? 'findBus' : 'pickBus';
  return p.geo.active ? 'gps' : 'noGps';
}

export function GuidePanel(p: Props) {
  const s = p.steps[p.step]!;
  const leg = p.route.legs[s.legIndex]!;
  const next = p.steps[p.step + 1];
  const last = p.step === p.steps.length - 1;

  // Where on the ride the user is: the followed train for subway, otherwise GPS.
  const stops = s.kind === 'ride' && leg.mode !== 'WALK' ? leg.stopList : undefined;
  const seen = useRef({ leg: '', index: -1 });
  const [departedFor, setDepartedFor] = useState('');
  const rideKey = `${p.route.id}:${s.legIndex}`;
  if (seen.current.leg !== rideKey) seen.current = { leg: rideKey, index: -1 };
  let at: StopPosition | null = null;
  // The phone's location first: it costs nothing. The chosen bus is asked only when that fails.
  const phoneAt = stops && leg.mode === 'BUS' && p.geo.active && p.geo.fix ? gpsStop(stops, p.geo.fix, p.now, seen.current.index, undefined, p.road) : null;
  const busFix = useBusFix(p.apiBase, stops && leg.mode === 'BUS' ? p.busId : null, !phoneAt);
  let byBus = false;
  if (stops) {
    const t = p.train.tracking;
    // The train counts stations by name; it only lines up with a list of the same length.
    // Subway GPS is unreliable underground, so only the chosen train marks it; old reports do not.
    if (leg.mode === 'SUBWAY') {
      if (p.train.trainNo && t.state === 'ok' && 'reached' in t.progress && leg.stopNames?.length === stops.length && !(t.receivedAt !== null && p.now - t.receivedAt > 180_000))
        at = { reached: t.progress.reached, stopped: t.progress.stopped, source: 'train' };
    } else {
      at = phoneAt ?? (busFix && gpsStop(stops, busFix, p.now, seen.current.index, BUS_MAX_AGE_MS, p.road));
      byBus = !phoneAt && !!at;
    }
    if (at) seen.current.index = at.reached;
  }
  const left = stops && at ? stops.length - 1 - at.reached : null;
  const lost = !!stops && !at && seen.current.index >= 0;
  // Asked for only when it could not be found, and while it still helps.
  const askBus = s.kind === 'ride' && leg.mode === 'BUS' && !!p.apiBase && !!p.alert?.on && !p.busId && (left === null || left > 1) && rideHint(leg, p) === 'pickBus';
  // On a bus the phone itself sees when to get off; said once for each.
  const busLeft = leg.mode === 'BUS' && left !== null && left <= 1 ? left : null;
  const [mini, setMini] = useState(false);
  const told = useRef('');
  useEffect(() => {
    if (busLeft === null || !isTransit(leg) || told.current === `${rideKey}:${busLeft}`) return;
    told.current = `${rideKey}:${busLeft}`;
    navigator.vibrate?.(busLeft === 0 ? [200, 100, 200] : 200);
    p.alert?.say(busMessage(leg.to.name, busLeft, afterRide(p.route, s.legIndex).after)!);
  }, [busLeft, rideKey]); // eslint-disable-line
  const title = left === null ? (lost ? `${leg.to.name} 하차` : s.title) : left === 1 ? (leg.mode === 'BUS' ? '다음 정류장에서 내리세요' : '다음 역에서 내리세요') : left > 0 ? `${left}정거장 후 ${leg.to.name} 하차` : `${leg.to.name} 도착 · 내리세요`;

  // Alighting time from the stops still to go, assuming they are evenly spaced in time.
  const alightIn = stops && left !== null && left > 0 && stops.length > 1 ? (leg.duration * left) / (stops.length - 1) : null;

  // Arrival from where the user is now; without a position, from the time spent on this step.
  const began = useRef({ step: -1, at: p.now });
  if (began.current.step !== p.step) began.current = { step: p.step, at: p.now };
  const toGo = remainingSeconds(p.route, {
    legIndex: s.legIndex,
    kind: s.kind,
    left,
    stops: stops?.length ?? 0,
    position: p.geo.active && p.geo.fix ? p.geo.fix.position : null,
    elapsed: (p.now - began.current.at) / 1000,
  });
  const eta = p.now + toGo.seconds * 1000;

  // Getting off next or now: the banner stands out even with the panel folded.
  const urgent = left === 0 || (s.kind === 'ride' && p.train.tracking.state === 'ok' && p.train.tracking.progress.kind.startsWith('alight'));

  const line = isTransit(leg) && (s.kind === 'board' || s.kind === 'ride') ? (leg.mode === 'SUBWAY' ? leg.line.replace(/호선.*$/, '') : leg.line) : null;
  const details = left === 1 ? [leg.to.name, ...s.details] : s.details;

  // The card folded away: only what to do next, on a button that brings the card back.
  const next1 = s.kind === 'board' ? (p.arrivals.get(s.legIndex)?.vehicles[0]?.arrivalAt ?? NaN) - p.now : NaN;
  const brief =
    left !== null
      ? left > 1 ? `${left}정거장 남음` : left === 1 ? '다음에 하차' : '지금 하차'
      : s.kind === 'ride' ? `${leg.to.name} 하차`
      : s.kind === 'board' ? (Number.isFinite(next1) ? (next1 < 60_000 ? '곧 도착' : `${Math.floor(next1 / 60_000)}분 뒤 도착`) : '승차')
      : s.kind === 'walk' ? `걷기 ${Math.max(1, Math.round(leg.duration / 60))}분`
      : kindLabel[s.kind];

  return (
    <section className="guide" aria-label="길 안내">
      <TopSlot>
        {mini && (
          <button type="button" className={`banner-mini ${urgent ? 'urgent' : ''}`} aria-expanded={false} onClick={() => setMini(false)}>
            {line && (
              <span className="line-chip" style={{ background: lineColor(leg), color: inkOn(lineColor(leg)) }}>
                {line}
              </span>
            )}
            <span aria-live="polite">{brief}</span>
            <span className="sr-only">, 안내판 펼치기</span>
          </button>
        )}
        <div hidden={mini} className={`banner ${urgent ? 'urgent' : ''}`}>
          <div className="guide-head">
            {line && (
              <span className="line-chip" style={{ background: lineColor(leg), color: inkOn(lineColor(leg)) }}>
                {line}
              </span>
            )}
            <span className={`kind ${s.kind}`}>{kindLabel[s.kind]}</span>
            <b className="muted">
              {p.step + 1} / {p.steps.length}
            </b>
            <button type="button" className="banner-fold" aria-label="안내판 접기" aria-expanded onClick={() => setMini(true)}>
              <Icon name="chevron" size={18} />
            </button>
          </div>
          <div aria-live="polite">
            <h2 key={p.step} className="guide-title">
              {title}
            </h2>
          </div>
          {details.length > 0 && <p className="guide-details">{details.join(' · ')}</p>}
          {alightIn !== null && (
            <p className="guide-details">
              <b>{clock(p.now + alightIn * 1000)} 하차 예상</b> · 약 {Math.max(1, Math.round(alightIn / 60))}분 뒤 (남은 정거장 기준 추정)
            </p>
          )}
          {/* Only with a known position: a guessed one would look real. */}
          {stops && left !== null && stops.length > 1 && (
            <div className="track" role="img" aria-label={`${leg.from.name}에서 ${leg.to.name}까지 ${left}정거장 남음`}>
              <span className="rail">
                <i style={{ width: `${((stops.length - 1 - left + (at!.stopped ? 0 : 0.5)) / (stops.length - 1)) * 100}%` }} />
              </span>
              <span>{leg.from.name}</span>
              <span>{leg.to.name}</span>
            </div>
          )}
        </div>
      </TopSlot>
      {p.headSlot &&
        createPortal(
          <p className="eta">
            <span>
              <b>{clock(eta)}</b> 도착
            </span>
            <small>{toGo.seconds > 0 ? `약 ${Math.ceil(toGo.seconds / 60)}분 남음 · ` : ''}{toGo.byPosition ? '현재 위치 기준' : '안내 단계 기준'}</small>
          </p>,
          p.headSlot,
        )}

      {isTransit(leg) && s.kind === 'ride' && <RideAlertRow alert={p.alert} hint={rideHint(leg, p)} />}
      {askBus && isTransit(leg) && <DepartedBus ask near={at?.reached} road={p.road} key={rideKey} apiBase={p.apiBase} leg={leg} onPick={p.onPickBus} />}
      {p.nearBoarding ? (
        <RideAlertRow alert={p.alert} hint={p.waitingFor ? 'board' : 'wait'} what={p.waitingFor} />
      ) : (
        (s.kind === 'walk' || s.kind === 'transfer') && !p.hint.arrived && <RideAlertRow alert={p.alert} hint={next?.kind === 'arrive' ? 'arrive' : 'walk'} />
      )}

      {s.kind === 'ride' && leg.mode === 'SUBWAY' && p.apiBase && !p.train.trainNo && (
        <TrainPicker apiBase={p.apiBase} leg={leg} arrivals={p.arrivals.get(s.legIndex)} onPick={p.onPickTrain} />
      )}

      {stops && leg.mode === 'BUS' && p.busId && (
        <p className="fine">
          {p.busFound !== null && <b>탄 버스를 찾았습니다{p.busFound && ` · ${p.busFound}`}<br /></b>}
          {byBus ? '고른 버스의 위치로 안내하고 있습니다' : at ? '휴대폰 위치로 안내하고 있습니다' : checking(p.geo, p.now) ? '현재 위치를 확인하는 중…' : '고른 버스의 위치를 아직 받지 못했습니다'}{' '}
          <button className="ghost small" onClick={p.onForgetBus}>
            버스 선택 취소
          </button>{' '}
          이전 단계에서 다시 고를 수 있습니다
        </p>
      )}

      {stops && (
        <StopList
          stops={stops}
          color={lineColor(leg)}
          at={at}
          hint={
            leg.mode === 'SUBWAY'
              ? p.train.trainNo
                ? '열차 위치를 확인하지 못했습니다'
                : '' // the picker above asks
              : p.geo.active
                ? noPlace(p.geo, p.now)
                : '위치를 켜면 현재 정류장을 표시합니다'
          }
        />
      )}

      {leg.mode !== 'WALK' && (s.kind === 'board' || s.kind === 'ride') && (
        <div className="guide-facts">
          {s.kind === 'board' && (
            <p className="big-arrival">
              <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={0} now={p.now} crowd />
              {p.arrivals.get(s.legIndex)?.vehicles[1] && (
                <span className="muted">
                  다음 <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={1} now={p.now} crowd />
                </span>
              )}
            </p>
          )}
          {/* "정보 없음" once is enough: no crowding badge beside it. */}
          {!(s.kind === 'board' && crowdPerBus(p.arrivals.get(s.legIndex))) && (leg.congestion || s.kind !== 'board' || p.arrivals.get(s.legIndex)?.vehicles.length !== 0) && (
            <p className="facts">
              {/* Arrivals stop refreshing after boarding, so an old reading must not look live. */}
              <LiveCongestion snapshot={s.kind === 'board' ? p.arrivals.get(s.legIndex) : null} fallback={leg.congestion} />
            </p>
          )}
          {leg.mode === 'SUBWAY' && s.kind === 'board' && <BoardingPosition apiBase={p.apiBase || null} leg={leg} transfer={p.route.legs.slice(s.legIndex + 1).some(isTransit)} snapshot={p.seating.get(s.legIndex)} />}
          {s.kind === 'board' && leg.mode === 'BUS' && p.arrivals.get(s.legIndex)?.service?.map((line) => <p key={line} className="fine">{line}</p>)}
          {s.kind === 'board' && leg.mode === 'BUS' && p.apiBase && (
            <div className="picker">
              {(p.arrivals.get(s.legIndex)?.source === 'realtime' ? p.arrivals.get(s.legIndex)!.vehicles : []).map(
                (v, i) =>
                  v.vehId && (
                    <button key={v.vehId} className="ghost" onClick={() => p.onPickBus(v.vehId!, v.routeId)}>
                      <span>{v.route ? <><BusName route={v.route} kind={v.kind} lowFloor={v.lowFloor} /> 탑승 <BusCrowd vehicle={v} /></> : '이 버스 탑승'}</span>
                      <span className="muted">
                        <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={i} now={p.now} bare />
                      </span>
                    </button>
                  ),
              )}
            </div>
          )}
          {s.kind === 'board' && leg.mode === 'SUBWAY' && p.apiBase && (
            <div className="picker">
              {(p.arrivals.get(s.legIndex)?.source === 'realtime' ? p.arrivals.get(s.legIndex)!.vehicles : []).map(
                (v, i) =>
                  v.trainNo && (
                    <button key={v.trainNo} className="ghost" onClick={() => p.onPickTrain(v.trainNo!)}>
                      <span>
                        이 열차 탑승 <small className="muted">{v.terminal ? `${v.terminal}행` : v.trainNo}</small>
                        {endsShort(leg, v.terminal ?? '') && <em> · {leg.to.name} 전에 운행이 끝납니다</em>}
                      </span>
                      <span className="muted">
                        <ArrivalText snapshot={p.arrivals.get(s.legIndex)} index={i} now={p.now} bare />
                      </span>
                    </button>
                  ),
              )}
            </div>
          )}
          {s.kind === 'board' && leg.mode === 'SUBWAY' && p.apiBase &&
            (departedFor === rideKey ? (
              <TrainPicker apiBase={p.apiBase} leg={leg} arrivals={p.arrivals.get(s.legIndex)} onPick={p.onPickTrain} />
            ) : (
              <button className="row-button" onClick={() => setDepartedFor(rideKey)}>
                <Icon name="history" /> 이미 지나간 열차 고르기 <Icon name="chevron" size={16} />
              </button>
            ))}
          {leg.mode === 'BUS' && p.apiBase && (s.kind === 'board' || !p.busId) && !askBus && <DepartedBus road={p.road} key={rideKey} apiBase={p.apiBase} leg={leg} onPick={p.onPickBus} />}
          {leg.mode === 'BUS' && p.apiBase && <BusInfo key={`info:${rideKey}`} apiBase={p.apiBase} leg={leg} />}
          {leg.mode === 'SUBWAY' && p.apiBase && <Timetable key={`${p.route.id}:${s.legIndex}`} apiBase={p.apiBase} leg={leg} now={p.now} />}
          {leg.mode === 'SUBWAY' && p.apiBase && <ExitDoors apiBase={p.apiBase} leg={leg} />}
        </div>
      )}

      {s.kind === 'ride' && leg.mode === 'SUBWAY' && <TrainBox {...p} />}
      {(s.kind === 'walk' || s.kind === 'transfer') && <WalkNote {...p} />}
      {p.signalsShown && <p className="signal-note"><Icon name="light" size={16} /> 지도에 나온 신호 시간은 참고용입니다. 건널 때는 실제 신호를 확인해 주세요.</p>}
      {p.signalsLimited && <p className="signal-note"><Icon name="light" size={16} /> 신호 조회 한도를 다 써서 지금은 남은 시간을 볼 수 없습니다</p>}
      {p.signalWhy?.map((why) => (
        <p key={why} className="signal-note">
          <Icon name="light" size={16} /> 남은 시간 '–': {why}
        </p>
      ))}

      {p.hint.arrived ? (
        <div className="hint ok" role="status">
          목적지 근처입니다
          <button className="small" onClick={p.onEnd}>
            안내 종료
          </button>
        </div>
      ) : p.hint.offRoute ? (
        <div className="hint warn" role="alert">
          경로에서 벗어난 것 같습니다
          <button className="small" onClick={p.onReroute}>
            여기서 다시 찾기
          </button>
        </div>
      ) : p.hint.advanceTo !== undefined ? (
        <div className="hint" role="status">
          지금 위치는 ‘{p.steps[p.hint.advanceTo]!.title}’ 단계입니다
          <button className="small" onClick={() => p.onStep(p.hint.advanceTo!)}>
            이동
          </button>
        </div>
      ) : null}

      {p.movedFrom !== null && !p.hint.arrived && !p.hint.offRoute && p.hint.advanceTo === undefined && (
        <div className="hint" role="status">
          위치에 맞춰 이 단계로 넘어왔습니다
          <button className="small" onClick={() => p.onStep(p.movedFrom!)}>
            되돌리기
          </button>
        </div>
      )}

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
        {p.flag}
        <button className="ghost small" onClick={p.onToggleGps}>
          {p.geo.active ? '위치 끄기' : '위치 켜기'}
        </button>
      </div>
    </section>
  );
}

function TrainBox(p: Props) {
  const { tracking, trainNo } = p.train;
  if (!trainNo) return null; // the picker asks
  const status =
    tracking.state === 'ok'
      ? tracking.progress.text
      : tracking.state === 'loading'
        ? '열차 위치 확인 중…'
        : tracking.state === 'not-found'
          ? '열차 위치 정보 없음'
          : tracking.state === 'error'
            ? '열차 위치를 불러오지 못했습니다'
            : '';
  const kind = tracking.state === 'ok' ? tracking.progress.kind : 'unknown';
  const last = p.step === p.steps.length - 1;
  return (
    <div className={`train-box ${kind}`} role="status" aria-live="polite">
      <p className="train-status"><Icon name="train" /> {status}</p>
      <p className="train-meta">
        <span className="muted">{trainNo}번 열차 · 실시간</span>
        <button className="ghost small" onClick={p.onForgetTrain}>
          열차 변경
        </button>
        {kind === 'alight-now' && !last && (
          <button className="primary small" onClick={() => p.onStep(p.step + 1)}>
            하차 완료
          </button>
        )}
      </p>
    </div>
  );
}

/** Says plainly whether the dotted line is a real walking path or only a straight line. */
function WalkNote(p: Props) {
  const i = p.steps[p.step]!.legIndex;
  if (p.route.legs[i - 1]?.mode === 'SUBWAY' && p.route.legs[i + 1]?.mode === 'SUBWAY')
    return <p className="signal-note">역 안에서 환승합니다. 지도의 선 대신 환승 표지판을 따라가세요.</p>;
  if (p.walk.path)
    return (
      <p className="signal-note">
        점선을 따라 걸으세요{p.walk.path.crossings.length > 0 && `. 선이 끊긴 ${p.walk.path.crossings.length}곳은 횡단보도로 건너세요.`}
      </p>
    );
  if (p.walk.loading) return <p className="signal-note">보행 경로를 불러오는 중…</p>;
  return <p className="note"><Icon name="alert" size={16} /> 보행 경로를 받지 못해 점선을 직선으로 그렸습니다. 실제 길과 횡단보도로 걸어 주세요.</p>;
}
