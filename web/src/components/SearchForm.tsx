import { Icon } from './Icon';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Place } from '../domain/types';
import { currentLocationPlace } from '../data/provider';
import { departureLabel, fromInput, suggested, toInput } from '../domain/departure';
import { MAX_VIAS } from '../domain/waypoints';
import { PlaceInput } from './PlaceInput';

export type Preference = 'comfort' | 'fast';

interface Props {
  origin: Place | null;
  destination: Place | null;
  vias: Place[];
  preference: Preference;
  extraMinutes: number;
  /** Chosen departure (epoch ms); null leaves now. */
  leaveAt: number | null;
  onLeaveAt(at: number | null): void;
  locating: boolean;
  search(query: string): Promise<Place[]>;
  /** A search is on show: only its summary, so the results are not pushed off the screen. */
  compact: boolean;
  onEdit(): void;
  /** Back to the results of the last search, dropping what was changed; absent when there are none. */
  onBack?(): void;
  /** Beside the summary. */
  aside?: ReactNode;
  /** No origin means the current location. */
  onSearch(origin: Place | null, destination: Place, vias: Place[]): void;
  onUseLocation(): void;
  onPreference(p: Preference): void;
  onExtraMinutes(m: number): void;
}

export function SearchForm(props: Props) {
  const [from, setFrom] = useState<Place | null>(props.origin);
  const [to, setTo] = useState<Place | null>(props.destination);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setFrom(props.origin), [props.origin]);
  useEffect(() => setTo(props.destination), [props.destination]);
  const nextKey = useRef(0);
  const row = (place: Place | null) => ({ key: nextKey.current++, place, stay: Math.round((place?.stay ?? 0) / 60) });
  const [vias, setVias] = useState(() => props.vias.map(row));
  useEffect(() => setVias(props.vias.map(row)), [props.vias]);
  const still = useReducedMotion();
  const form = useRef<HTMLFormElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = String(new FormData(e.currentTarget as HTMLFormElement).get('from') ?? '').trim();
    if (!from && typed) return setError('출발지를 검색 결과에서 골라 주세요');
    if (!to) return setError('목적지를 검색 결과에서 골라 주세요');
    const through = vias.flatMap((v) => (v.place ? [{ ...v.place, stay: v.stay * 60 || undefined }] : []));
    if (through.length < vias.length) return setError('경유지를 검색 결과에서 골라 주세요');
    const stops = [from, ...through, to];
    if (stops.some((s, i) => i && (s?.id ?? 'current') === (stops[i - 1]?.id ?? 'current'))) return setError('이어지는 두 장소가 같아요');
    if (props.leaveAt !== null && props.leaveAt < Date.now() - 60_000) return setError('출발 시각이 이미 지났어요');
    setError(null);
    props.onSearch(from, to, through);
  };

  return (
    <div className={`search ${props.compact ? 'compact' : ''}`}>
      {props.compact && (
        <div className="trip">
          <button type="button" className="trip-edit" onClick={props.onEdit} aria-label="출발지와 목적지 수정">
            <span className="trip-names">
              {props.leaveAt !== null && <small>{departureLabel(props.leaveAt, Date.now())} 출발</small>}
              {[from, ...vias.map((v) => v.place), to].map((p) => p?.name ?? '현재 위치').join(' → ')}
            </span>
            <span className="trip-change">수정</span>
          </button>
          {props.aside}
        </div>
      )}
      <form ref={form} id="search-form" hidden={props.compact} className="search-fields" onSubmit={submit} noValidate>
        <PlaceInput
          label="출발지"
          name="from"
          placeholder="현재 위치에서 출발"
          dot="from"
          value={from}
          onChange={setFrom}
          search={props.search}
          trailing={
            <button type="button" className="icon-button" aria-label={props.locating ? '현재 위치 확인 중' : '현재 위치를 출발지로'} onClick={props.onUseLocation} disabled={props.locating}>
              <Icon name="locate" />
            </button>
          }
        />
        <AnimatePresence initial={false}>
          {vias.map((v, i) => (
            <motion.div
              key={v.key}
              className="via-row"
              initial={{ opacity: 0, y: still ? 0 : -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: still ? 0 : -10 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
            >
              <PlaceInput
                label={vias.length > 1 ? `경유지 ${i + 1}` : '경유지'}
                dot="via"
                value={v.place}
                onChange={(place) => setVias((list) => list.map((x) => (x.key === v.key ? { ...x, place } : x)))}
                search={props.search}
                trailing={
                  <>
                    <select
                      className="stay"
                      aria-label={`경유지 ${i + 1} 머무는 시간`}
                      value={v.stay}
                      onChange={(e) => setVias((list) => list.map((x) => (x.key === v.key ? { ...x, stay: Number(e.target.value) } : x)))}
                    >
                      {[0, 5, 10, 15, 30, 60, 120].map((m) => (
                        <option key={m} value={m}>
                          {m ? `${m}분 머묾` : '바로 출발'}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="icon-button" aria-label={`경유지 ${i + 1} 삭제`} onClick={() => setVias((list) => list.filter((x) => x.key !== v.key))}>
                      <Icon name="close" />
                    </button>
                  </>
                }
              />
            </motion.div>
          ))}
        </AnimatePresence>
        <PlaceInput
          label="목적지"
          placeholder="어디로 갈까요?"
          dot="to"
          value={to}
          onChange={setTo}
          search={props.search}
          trailing={
            <button
              type="button"
              className="icon-button"
              aria-label="출발지와 목적지 바꾸기"
              onClick={() => {
                // An empty origin means the current location, which `onSearch` reads.
                const typed = form.current && String(new FormData(form.current).get('from') ?? '').trim();
                if (!from && !to) return;
                setFrom(to);
                setTo(from ?? (typed ? null : currentLocationPlace([0, 0])));
                setVias((list) => [...list].reverse());
              }}
            >
              <Icon name="swap" />
            </button>
          }
        />
      </form>
      {!props.compact && (vias.length < MAX_VIAS || props.onBack || props.leaveAt === null) && (
        <div className="form-links">
          {vias.length < MAX_VIAS && (
            <button type="button" className="add-via" onClick={() => setVias((list) => [...list, row(null)])}>
              <Icon name="plus" size={16} /> 경유지 추가
            </button>
          )}
          {props.leaveAt === null && (
            <button type="button" className="add-via" onClick={() => props.onLeaveAt(suggested(Date.now()))}>
              <Icon name="clock" size={16} /> 출발 시각 지정
            </button>
          )}
          {props.onBack && (
            <button
              type="button"
              className="add-via back"
              onClick={() => {
                setFrom(props.origin);
                setTo(props.destination);
                setVias(props.vias.map(row));
                setError(null);
                props.onBack!();
              }}
            >
              검색 결과로 돌아가기
            </button>
          )}
        </div>
      )}
      {!props.compact && props.leaveAt !== null && (
        <div className="leave">
          <Icon name="clock" />
          <input
            type="datetime-local"
            aria-label="출발 날짜와 시각"
            value={toInput(props.leaveAt)}
            min={toInput(Date.now())}
            onChange={(e) => {
              const at = fromInput(e.target.value);
              if (at !== null) props.onLeaveAt(at); // an emptied field keeps the last time
            }}
          />
          <span>출발</span>
          <button type="button" className="icon-button" aria-label="지금 출발로 바꾸기" onClick={() => props.onLeaveAt(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}
      <div className="search-row">
        <div className="segmented" role="radiogroup" aria-label="이동 성향">
          {(['comfort', 'fast'] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={props.preference === p}
              className={props.preference === p ? `on ${p}` : ''}
              onClick={() => props.onPreference(p)}
            >
              {p === 'comfort' ? '편하게' : '빠르게'}
            </button>
          ))}
        </div>
        {/* Reorders results, so it is there once there are some. */}
        {props.compact && (
          <label className="extra">
            <span>추가 허용 시간</span>
            <select value={props.extraMinutes} onChange={(e) => props.onExtraMinutes(Number(e.target.value))}>
              {[0, 5, 10, 15, 20, 30].map((m) => (
                <option key={m} value={m}>
                  {m ? `+${m}분` : '없음'}
                </option>
              ))}
            </select>
          </label>
        )}
        {!props.compact && (
          <button type="submit" form="search-form" className="primary">
            경로 찾기
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
