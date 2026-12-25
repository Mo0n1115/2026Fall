import type { Ref } from 'react';
import { departureLabel } from '../domain/departure';
import type { Place } from '../domain/types';
import { PreferenceToggle, type Preference } from './PreferenceToggle';

interface Props {
  /** Origin, waypoints, destination of the search on show. */
  places: Place[];
  /** Chosen departure (epoch ms) still to come; null when it leaves now. */
  leaveAt: number | null;
  preference: Preference;
  extraMinutes: number;
  /** Where the save button goes. */
  asideRef: Ref<HTMLSpanElement>;
  onEdit(): void;
  onPreference(p: Preference): void;
  onExtraMinutes(m: number): void;
}

/** Head of the results: what was searched, and how to order what was found. */
export function TripBar(props: Props) {
  return (
    <div className="search compact">
      <div className="trip">
        <button type="button" className="trip-edit" onClick={props.onEdit} aria-label="출발지와 목적지 수정">
          <span className="trip-names">
            {props.leaveAt !== null && <small>{departureLabel(props.leaveAt, Date.now())} 출발</small>}
            {props.places.map((p) => p.name).join(' → ')}
          </span>
          <span className="trip-change">수정</span>
        </button>
        <span ref={props.asideRef} className="trip-aside" />
      </div>
      <div className="search-row">
        <PreferenceToggle value={props.preference} onChange={props.onPreference} />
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
      </div>
    </div>
  );
}
