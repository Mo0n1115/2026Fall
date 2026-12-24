import type { Route } from '../domain/types';
import { legLabel, mins } from './format';

/** Official colours of Seoul subway lines; other lines keep the general subway colour. */
const LINE_COLORS: Record<string, string> = {
  '1': '#0052a4', '2': '#00843d', '3': '#c95f00', '4': '#007fb0', '5': '#7f4a95', '6': '#a9601f', '7': '#5c6400', '8': '#c3105c', '9': '#8a7d55',
};

export const lineColor = (leg: Route['legs'][number]) => (leg.mode === 'SUBWAY' ? LINE_COLORS[leg.line.match(/^([1-9])호선/)?.[1] ?? ''] : undefined);

/** Proportional bar of each leg's time, labelled in text so colour is not the only cue. */
export function LegBar({ route }: { route: Route }) {
  return (
    <div className="legbar" role="img" aria-label={route.legs.map((l) => `${legLabel(l)} ${mins(l.duration)}분`).join(', ')}>
      {route.legs.map((leg, i) => (
        <span key={i} className={`legbar-seg ${leg.mode.toLowerCase()}`} style={{ flexGrow: leg.duration, background: lineColor(leg) }}>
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
