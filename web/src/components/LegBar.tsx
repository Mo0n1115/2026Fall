import { Icon } from './Icon';
import { KIND_COLOR } from './BusName';
import type { Route } from '../domain/types';
import { legLabel, mins } from './format';

import { inkOn, subwayColor } from '../domain/lineColors';

export const lineColor = (leg: Route['legs'][number]) =>
  leg.mode === 'SUBWAY' ? subwayColor(leg.line) : leg.mode === 'BUS' ? KIND_COLOR[leg.busKind ?? ''] : undefined;

/** Proportional bar of each leg's time, labelled in text so colour is not the only cue. */
export function LegBar({ route }: { route: Route }) {
  return (
    <div className="legbar" role="img" aria-label={route.legs.map((l) => `${legLabel(l)} ${mins(l.duration)}분`).join(', ')}>
      {route.legs.map((leg, i) => (
        <span key={i} className={`legbar-seg ${leg.mode.toLowerCase()}`} style={{ flexGrow: leg.duration, background: lineColor(leg), color: inkOn(lineColor(leg)) }}>
          {leg.duration >= 240 && (
            <>
              <Icon name={leg.mode === 'WALK' ? 'walk' : leg.mode === 'BUS' ? 'bus' : 'train'} size={13} /> {mins(leg.duration)}
            </>
          )}
        </span>
      ))}
    </div>
  );
}
