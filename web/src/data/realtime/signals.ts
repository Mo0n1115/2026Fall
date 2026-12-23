import { crosswalkSide, isSeoulRule, matchCrossings, confirmByLights } from '../../domain/crosswalkSignal';
import type { LatLng } from '../../domain/types';
/** Shape returned by /api/signals (see server/signals.ts). Reference information only. */
export type Phase = 'go' | 'clear' | 'stop' | 'unknown';
export interface PedSignal { dir: string; label: string; phase: Phase; remaining: number | null }
export interface SignalIntersection {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distance: number;
  ageMs: number | null;
  signals: PedSignal[];
}
export interface SignalsPayload { observedAt: number; intersections: SignalIntersection[]; upstreamError?: string }

/**
 * Merge answers that arrived at different times. Each state's age grows by the time it waited for
 * the others, so a fast answer never looks fresher than it is; the youngest copy of a junction wins.
 */
export function mergeSignals(answers: { arrivedAt: number; intersections: SignalIntersection[] }[], now: number): SignalIntersection[] {
  const byId = new Map<string, SignalIntersection>();
  for (const { arrivedAt, intersections } of answers) {
    for (const i of intersections) {
      if (!i.signals.length || i.ageMs === null) continue;
      const aged = { ...i, ageMs: i.ageMs + Math.max(0, now - arrivedAt) };
      const prev = byId.get(i.id);
      if (!prev || aged.ageMs < prev.ageMs!) byId.set(i.id, aged);
    }
  }
  return [...byId.values()];
}

export type JunctionPosition = { id: string; lat: number; lng: number };

/** Every junction the answers named, with or without a usable signal: a neighbour must not go unnoticed. */
export function junctionPositions(answers: { intersections: SignalIntersection[] }[]): JunctionPosition[] {
  return [...new Map(answers.flatMap((a) => a.intersections).map((i) => [i.id, { id: i.id, lat: i.lat, lng: i.lng }])).values()];
}

/** A state older than this is not shown (same limit as the server). */
export const MAX_AGE_MS = 15_000;

/** Age of the state now: its age at the server plus the time since we received it. */
const ageNow = (ageMs: number | null, receivedAt: number, now: number) => (ageMs === null ? Infinity : ageMs + Math.max(0, now - receivedAt));

/** Seconds left now for one signal; null when unknown or the state is too old. */
export function secondsLeft(s: PedSignal, ageMs: number | null, receivedAt: number, now: number): number | null {
  const age = ageNow(ageMs, receivedAt, now);
  if (s.remaining === null || age > MAX_AGE_MS) return null;
  return Math.max(0, Math.round(s.remaining - age / 1000));
}

const PHASE_WORD: Record<Phase, string> = { go: '초록불', clear: '깜빡임', stop: '빨간불', unknown: '정보 없음' };

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Phase and words for one signal now; shared by the junction badge and the crosswalk chips. */
function chip(s: PedSignal, ageMs: number | null, receivedAt: number, now: number): { phase: Phase; text: string; seconds: number | null } {
  const left = secondsLeft(s, ageMs, receivedAt, now);
  // Once the countdown ends the colour may be wrong, so show neither phase nor time.
  const phase: Phase = ageNow(ageMs, receivedAt, now) > MAX_AGE_MS || left === 0 ? 'unknown' : s.phase;
  const seconds = phase === 'unknown' ? null : left;
  return { phase, seconds, text: left === 0 ? '전환 중' : `${PHASE_WORD[phase]}${seconds === null ? '' : ` ${seconds}초`}` };
}

/** Badge markup shared by the Kakao and Leaflet maps (words as well as colour). */
export function signalBadgeHtml(i: SignalIntersection, receivedAt: number, now: number): string {
  const chips = i.signals
    .map((s) => {
      const c = chip(s, i.ageMs, receivedAt, now);
      // Named by the side the crosswalk is on: the data's own direction is 90° away from it.
      const side = isSeoulRule(i.lat, i.lng) ? crosswalkSide(s.dir) : null;
      return `<span class="sig-chip ${c.phase}">${side ? `${side}쪽` : esc(s.label)} ${c.text}</span>`;
    })
    .join('');
  return `<div class="sig-badge" role="img" aria-label="${esc(i.name)} 보행 신호"><b class="sig-name">🚦 ${esc(i.name)}</b><span class="sig-grid ${i.signals.length > 1 ? 'two' : ''}">${chips}</span></div>`;
}

export interface SignalMarker { key: string; position: LatLng; html: string; onCrosswalk: boolean }

export interface LiveSignals {
  intersections: SignalIntersection[];
  junctions: JunctionPosition[];
  /** Crosswalks of the walking step being followed: they show "–" when there is no time for them. */
  asked: LatLng[][];
  lights: LatLng[] | null;
  receivedAt: number;
  now: number;
}

const middle = (line: LatLng[]): LatLng => [(line[0]![0] + line[line.length - 1]![0]) / 2, (line[0]![1] + line[line.length - 1]![1]) / 2];

/** A dot on the crosswalk, with only the seconds under it, coloured by phase; words stay for screen readers. */
function walkHtml(c: { phase: Phase; text: string; seconds: number | null } | null): string {
  if (!c) return '<div class="sig-walk" role="img" aria-label="횡단보도"><span class="sig-dot"></span></div>';
  return `<div class="sig-walk" role="img" aria-label="횡단보도 신호 ${c.text}"><span class="sig-dot"></span><span class="sig-chip ${c.phase}">${c.seconds === null ? '–' : `${c.seconds}초`}</span></div>`;
}

/**
 * What to draw: a dot on every walking-path crosswalk (signals or not), its time where the crosswalk
 * can be told apart, and a junction badge for the signals left over.
 */
export function signalMarkers(signals: LiveSignals | undefined, crossings: LatLng[][]): SignalMarker[] {
  const { intersections = [], junctions = [], asked = [], lights = null, receivedAt = 0, now = 0 } = signals ?? {};
  const usable = new Map(intersections.map((i) => [i.id, i.signals]));
  const known = junctions.map((j) => ({ ...j, signals: usable.get(j.id) ?? [] }));
  const matches = confirmByLights(matchCrossings(crossings, known, lights), known, lights);
  const times = new Map(
    matches.map((m) => {
      const i = intersections.find((x) => x.id === m.junctionId)!;
      return [m.position.join(), chip(i.signals.find((s) => s.dir === m.dir)!, i.ageMs, receivedAt, now)];
    }),
  );
  const waiting = new Set(asked.filter((l) => l.length).map((l) => middle(l).join()));
  const onWalk = new Map<string, SignalMarker>();
  for (const line of crossings) {
    if (!line.length) continue;
    const position = middle(line);
    const at = position.join();
    const c = times.get(at) ?? (waiting.has(at) ? { phase: 'unknown' as const, seconds: null, text: '정보 없음' } : null);
    onWalk.set(at, { key: `walk-${at}`, position, html: walkHtml(c), onCrosswalk: true });
  }
  const badges = intersections.flatMap((i): SignalMarker[] => {
    // The badge would cover the crosswalk time and its other directions are not being crossed.
    if (matches.some((m) => m.junctionId === i.id)) return [];
    return [{ key: `sig-${i.id}`, position: [i.lat, i.lng], html: signalBadgeHtml(i, receivedAt, now), onCrosswalk: false }];
  });
  return [...onWalk.values(), ...badges];
}
