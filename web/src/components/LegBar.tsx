import type { Route } from '../domain/types';
import { legLabel, mins } from './format';

/** Proportional bar of each leg's time, labelled in text so colour is not the only cue. */
export function LegBar({ route }: { route: Route }) {
  return (
    <div className="legbar" role="img" aria-label={route.legs.map((l) => `${legLabel(l)} ${mins(l.duration)}분`).join(', ')}>
      {route.legs.map((leg, i) => (
        <span key={i} className={`legbar-seg ${leg.mode.toLowerCase()}`} style={{ flexGrow: leg.duration }}>
          {leg.duration >= 240 && (
            <>
              {leg.mode === 'WALK' ? '🚶' : leg.mode === 'BUS' ? '🚌' : '🚇'} {mins(leg.duration)}
            </>
          )}
        </span>
      ))}
    </div>
  );
}
