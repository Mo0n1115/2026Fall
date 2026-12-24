import { distanceM, distanceToPathM } from './geo';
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
// With two or more directions reported it is a junction, not a mid-road signal, and its arms can start
// at about 13 m (고려대역 north arm). The walking direction and the surveyed light are checked as well.
const MIN_ARM_M = 10;
const nearest = (j: Junction) => (j.signals.length > 1 ? MIN_ARM_M : MIN_M);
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
export interface CrossingMatch { position: LatLng; junctionId: string; dir: string; midblock?: boolean }

/** Crosswalks of the walking path that clearly belong to exactly one reported signal. */
export function matchCrossings(crossings: LatLng[][], junctions: Junction[], lights: LatLng[] | null = null): CrossingMatch[] {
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
    const walk = bearing(a, z);
    if (distanceM(center, mid) < nearest(j)) {
      // A signal in the middle of a road sits on its one crosswalk, so there is no arm to compare.
      // Only when the city's data shows no lit crosswalk away from it and one direction is reported.
      const lit = (lights ?? []).filter((p) => distanceM(p, center) <= MAX_M);
      const only = j.signals.length === 1 ? j.signals[0]! : null;
      const d = only ? DIR_BEARING[only.dir] : undefined;
      if (!only || d === undefined || !lit.length || lit.some((p) => distanceM(p, center) > NEAR_LIGHT_M) || diff(walk, d, 180) > LINE_ERR) return [];
      return [{ position: mid, junctionId: j.id, dir: only.dir, midblock: true }];
    }
    const arm = bearing(center, mid);
    const fits = j.signals.filter((s) => {
      const d = DIR_BEARING[s.dir];
      return d !== undefined && diff(arm, d - 90) <= ARM_ERR && diff(walk, d, 180) <= LINE_ERR;
    });
    return fits.length === 1 ? [{ position: mid, junctionId: j.id, dir: fits[0]!.dir }] : [];
  });
}

const NEAR_LIGHT_M = 20;

/** Lit crosswalks close to the walking path's crossings (a small list to search every tick). */
export function lightsNear(crossings: LatLng[][], lights: LatLng[]): LatLng[] {
  const ends = crossings.flatMap((c) => c);
  return lights.filter((p) => ends.some((e) => Math.abs(e[0] - p[0]) < 0.001 && distanceM(e, p) <= 70));
}

/**
 * Keep a match only where Seoul's data has a lit crosswalk on the same arm. The dot stays on the
 * walking network's crossing, which sat on the map's stripes better than the surveyed point.
 * Without the data (`lights` null) nothing is dropped.
 */
export function confirmByLights(matches: CrossingMatch[], junctions: Junction[], lights: LatLng[] | null): CrossingMatch[] {
  if (!lights) return matches;
  return matches.filter((m) => {
    if (m.midblock) return true; // checked against the lights already
    const j = junctions.find((x) => x.id === m.junctionId)!;
    const center: LatLng = [j.lat, j.lng];
    return lights.some(
      (p) => distanceM(p, m.position) <= NEAR_LIGHT_M && distanceM(center, p) >= nearest(j) && diff(bearing(center, p), DIR_BEARING[m.dir]! - 90) <= ARM_ERR,
    );
  });
}

export interface CrosswalkData { lit: LatLng[]; unlit: LatLng[] }

/** Walking-path crosswalks that have a pedestrian light: the nearest surveyed one is lit and on the line. */
export function litCrossings(crossings: LatLng[][], data: CrosswalkData): LatLng[][] {
  return crossings.filter((line) => {
    if (!line.length) return false;
    const mid: LatLng = [(line[0]![0] + line.at(-1)![0]) / 2, (line[0]![1] + line.at(-1)![1]) / 2];
    let best: { d: number; lit: boolean } = { d: Infinity, lit: false };
    for (const [list, lit] of [[data.lit, true], [data.unlit, false]] as const)
      for (const p of list) {
        if (Math.abs(p[0] - mid[0]) > 0.001 || Math.abs(p[1] - mid[1]) > 0.0012) continue;
        const d = distanceM(mid, p);
        if (d < best.d) best = { d, lit };
      }
    const nearest = best.d;
    return best.lit && (nearest <= NEAR_LIGHT_M || data.lit.some((p) => distanceToPathM(p, line) <= NEAR_LIGHT_M));
  });
}
