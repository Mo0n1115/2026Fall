import { distanceM } from './geo';
import type { LatLng } from './types';

/**
 * Which crosswalk a Seoul (T-Data) pedestrian signal belongs to. `dir` is not the side of the
 * junction: `nt` goes with traffic coming from the north and lights the crosswalk on its right,
 * the WEST arm. So arm = dir − 90°, and people on it walk along the `dir` axis.
 * Worked out from live phases (never green with cross traffic) and checked against Seoul's
 * crosswalk positions (2026-12-23). A wrong match could show green on a red crossing, so anything
 * ambiguous gets no match.
 */
export const DIR_BEARING: Record<string, number> = { nt: 0, ne: 45, et: 90, se: 135, st: 180, sw: 225, wt: 270, nw: 315 };

/** Compass name of the side of the junction where `dir`'s crosswalk is. */
export function crosswalkSide(dir: string): string | null {
  const b = DIR_BEARING[dir];
  return b === undefined ? null : ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][((b + 270) % 360) / 45]!;
}

const MIN_M = 15; // closer than this the bearing from the centre is unreliable
const MAX_M = 50;
const ARM_ERR = 30;
const LINE_ERR = 35;

/** The rule was only checked on Seoul's T-Data; Ulsan (another source) is left as reported. */
export const isSeoulRule = (lat: number, lng: number) => !(lat > 35.3 && lat < 35.8 && lng > 128.9 && lng < 129.5);

function bearing(a: LatLng, b: LatLng): number {
  const dy = b[0] - a[0];
  const dx = (b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180);
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}
const diff = (a: number, b: number, turn = 360) => {
  const d = (((a - b) % turn) + turn) % turn;
  return Math.min(d, turn - d);
};

export interface Junction { id: string; lat: number; lng: number; signals: { dir: string }[] }
export interface CrossingMatch { position: LatLng; junctionId: string; dir: string }

/** Crosswalks of the walking path that clearly belong to exactly one reported signal. */
export function matchCrossings(crossings: LatLng[][], junctions: Junction[]): CrossingMatch[] {
  return crossings.flatMap((line) => {
    const a = line[0], z = line[line.length - 1];
    if (!a || !z || distanceM(a, z) < 3) return [];
    const mid: LatLng = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2];
    const near = junctions.filter((j) => distanceM([j.lat, j.lng], mid) <= MAX_M);
    // Two junctions in reach: the crosswalk could be either one's.
    if (near.length !== 1) return [];
    const j = near[0]!;
    if (!isSeoulRule(j.lat, j.lng)) return [];
    const center: LatLng = [j.lat, j.lng];
    if (distanceM(center, mid) < MIN_M) return [];
    const arm = bearing(center, mid);
    const walk = bearing(a, z);
    const fits = j.signals.filter((s) => {
      const d = DIR_BEARING[s.dir];
      return d !== undefined && diff(arm, d - 90) <= ARM_ERR && diff(walk, d, 180) <= LINE_ERR;
    });
    return fits.length === 1 ? [{ position: mid, junctionId: j.id, dir: fits[0]!.dir }] : [];
  });
}

const SNAP_M = 20;

/** Lit crosswalks close to the walking path's crossings (a small list to search every tick). */
export function lightsNear(crossings: LatLng[][], lights: LatLng[]): LatLng[] {
  const ends = crossings.flatMap((c) => c);
  return lights.filter((p) => ends.some((e) => Math.abs(e[0] - p[0]) < 0.001 && distanceM(e, p) <= 60));
}

/**
 * Put each match on Seoul's surveyed crosswalk, which sits on the painted one better than the walking
 * network does. It must be on the same arm: one candidate moves the match, several leave it where it
 * was, none drops it (no surveyed light there). Without the data (`lights` null) nothing changes.
 */
export function placeOnLights(matches: CrossingMatch[], junctions: Junction[], lights: LatLng[] | null): CrossingMatch[] {
  if (!lights) return matches;
  return matches.flatMap((m) => {
    const j = junctions.find((x) => x.id === m.junctionId)!;
    const center: LatLng = [j.lat, j.lng];
    const fits = lights.filter(
      (p) => distanceM(p, m.position) <= SNAP_M && distanceM(center, p) >= MIN_M && diff(bearing(center, p), DIR_BEARING[m.dir]! - 90) <= ARM_ERR,
    );
    if (fits.length === 0) return [];
    return [fits.length === 1 ? { ...m, position: fits[0]! } : m];
  });
}
