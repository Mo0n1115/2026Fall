export type Detent = 'folded' | 'mid' | 'full';

/** Heights in px. `mid` is where the panel rests when open: the user's own height if one was set, else `auto`. */
export interface Stops extends Record<Detent, number> {
  /** Half open, as tall as the content asks for. */
  auto: number;
}

/** Faster than this (px/s) is a flick to the next stop; slower means "leave it here". */
const FLICK = 600;
/** Less content than this shows nothing useful, so the panel folds instead. */
const SLIVER = 72;

export interface Rest {
  detent: Detent;
  /** Where the panel is headed, px. */
  height: number;
  /** The user's own open height: a new one, null for back to automatic, undefined for unchanged. */
  own?: number | null;
}

/** Where a released panel rests: exactly where it was let go, or at the next stop in the direction of a flick (`velocity` px/s, + grows). */
export function restAt(height: number, velocity: number, stops: Stops): Rest {
  if (Math.abs(velocity) >= FLICK) {
    const projected = height + velocity * 0.1;
    const ahead = (['folded', 'mid', 'full'] as const).filter((d) => (velocity > 0 ? stops[d] > height + 1 : stops[d] < height - 1));
    const end = velocity > 0 ? 'full' : 'folded';
    const detent = ahead.reduce<Detent>((best, d) => (Math.abs(stops[d] - projected) < Math.abs(stops[best] - projected) ? d : best), end);
    return { detent, height: stops[detent] };
  }
  // A little of the finger's speed is left, so that the panel glides to its stop.
  const rest = height + velocity * 0.05;
  if (Math.abs(rest - stops.auto) <= 12) return { detent: 'mid', height: stops.auto, own: null };
  if (rest > stops.full - 24) return { detent: 'full', height: stops.full };
  if (rest < stops.folded + SLIVER) return { detent: 'folded', height: stops.folded };
  return { detent: 'mid', height: rest, own: rest };
}

/** Past an end the panel still follows the finger, but less and less. */
export function rubberband(height: number, min: number, max: number): number {
  const soft = (over: number) => (over * max * 0.55) / (max + 0.55 * over);
  return height > max ? max + soft(height - max) : height < min ? min - soft(min - height) : height;
}

const KEY = 'teum:panel';

/** The user's own height as a share of the screen, kept on this device. */
export function loadPanel(): number | null {
  try {
    const share = Number(localStorage.getItem(KEY));
    return share > 0.1 && share < 1 ? share : null;
  } catch {
    return null;
  }
}

export function storePanel(share: number | null) {
  try {
    if (share === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(share));
  } catch {
    // Private mode: it lasts until the page is closed.
  }
}
