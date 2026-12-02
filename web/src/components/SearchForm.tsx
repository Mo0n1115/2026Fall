import { useState, type FormEvent } from 'react';
import type { Place } from '../domain/types';

export type Preference = 'comfort' | 'fast';

interface Props {
  places: Place[];
  origin: Place | null;
  destination: Place | null;
  preference: Preference;
  extraMinutes: number;
  locating: boolean;
  onSearch(origin: Place, destination: Place): void;
  onUseLocation(): void;
  onPreference(p: Preference): void;
  onExtraMinutes(m: number): void;
}

const norm = (s: string) => s.replace(/\s+/g, '').replace(/역$/, '');

export function SearchForm(props: Props) {
  const { places, origin, destination } = props;
  const [from, setFrom] = useState(origin?.name ?? '');
  const [to, setTo] = useState(destination?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [synced, setSynced] = useState({ origin, destination });
  if (origin !== synced.origin || destination !== synced.destination) {
    // Sync when places are set from outside (initial load, "현재 위치", re-route).
    setSynced({ origin, destination });
    if (origin && origin !== synced.origin) setFrom(origin.name);
    if (destination && destination !== synced.destination) setTo(destination.name);
  }

  const resolve = (text: string) =>
    text === origin?.name && origin ? origin : places.find((p) => norm(p.name) === norm(text)) ?? null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const o = resolve(from.trim());
    const d = resolve(to.trim());
    if (!o || !d) return setError(`${!o ? '출발지' : '목적지'}를 목록에서 골라 주세요`);
    if (o.id === d.id) return setError('출발지와 목적지가 같아요');
    setError(null);
    props.onSearch(o, d);
  };

  return (
    <form className="search" onSubmit={submit} noValidate>
      <datalist id="places">
        {places.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
      <div className="search-fields">
        <label className="field">
          <span className="dot from" aria-hidden="true" />
          <span className="sr-only">출발지</span>
          <input list="places" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="출발지" autoComplete="off" />
          <button type="button" className="ghost small" onClick={props.onUseLocation} disabled={props.locating}>
            {props.locating ? '확인 중…' : '◎ 현재 위치'}
          </button>
        </label>
        <label className="field">
          <span className="dot to" aria-hidden="true" />
          <span className="sr-only">목적지</span>
          <input list="places" value={to} onChange={(e) => setTo(e.target.value)} placeholder="목적지" autoComplete="off" />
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
        </label>
      </div>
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
        <button type="submit" className="primary">
          경로 찾기
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
