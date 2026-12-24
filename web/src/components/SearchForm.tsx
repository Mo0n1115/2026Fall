import { useEffect, useState, type FormEvent } from 'react';
import type { Place } from '../domain/types';
import { PlaceInput } from './PlaceInput';
import { TopSlot } from './TopSlot';

export type Preference = 'comfort' | 'fast';

interface Props {
  origin: Place | null;
  destination: Place | null;
  preference: Preference;
  extraMinutes: number;
  locating: boolean;
  search(query: string): Promise<Place[]>;
  onSearch(origin: Place, destination: Place): void;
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to) return setError(`${!from ? '출발지' : '목적지'}를 검색 결과에서 골라 주세요`);
    if (from.id === to.id) return setError('출발지와 목적지가 같아요');
    setError(null);
    props.onSearch(from, to);
  };

  return (
    <div className="search">
      <TopSlot>
      <form id="search-form" className="search-fields" onSubmit={submit} noValidate>
        <PlaceInput
          label="출발지"
          dot="from"
          value={from}
          onChange={setFrom}
          search={props.search}
          trailing={
            <button type="button" className="ghost small" onClick={props.onUseLocation} disabled={props.locating}>
              {props.locating ? '확인 중…' : '◎ 현재 위치'}
            </button>
          }
        />
        <PlaceInput
          label="목적지"
          dot="to"
          value={to}
          onChange={setTo}
          search={props.search}
          trailing={
            <button
              type="button"
              className="ghost small"
              aria-label="출발지와 목적지 바꾸기"
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
            >
              ⇅
            </button>
          }
        />
      </form>
      </TopSlot>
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
        <label className="extra">
          <span>추가 허용</span>
          <select value={props.extraMinutes} onChange={(e) => props.onExtraMinutes(Number(e.target.value))}>
            {[0, 5, 10, 15, 20, 30].map((m) => (
              <option key={m} value={m}>
                {m ? `+${m}분` : '없음'}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" form="search-form" className="primary">
          경로 찾기
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
