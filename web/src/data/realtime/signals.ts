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

/** Badge markup shared by the Kakao and Leaflet maps (words as well as colour). */
export function signalBadgeHtml(i: SignalIntersection, receivedAt: number, now: number): string {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const stale = ageNow(i.ageMs, receivedAt, now) > MAX_AGE_MS;
  const chips = i.signals
    .map((s) => {
      const left = secondsLeft(s, i.ageMs, receivedAt, now);
      // Once the countdown ends the colour may be wrong, so show neither phase nor time.
      const phase: Phase = stale || left === 0 ? 'unknown' : s.phase;
      const text = left === 0 ? '전환 중' : `${PHASE_WORD[phase]}${left === null || phase === 'unknown' ? '' : ` ${left}초`}`;
      return `<span class="sig-chip ${phase}">${esc(s.label)} ${text}</span>`;
    })
    .join('');
  return `<div class="sig-badge" role="img" aria-label="${esc(i.name)} 보행 신호"><b class="sig-name">🚦 ${esc(i.name)}</b><span class="sig-grid ${i.signals.length > 1 ? 'two' : ''}">${chips}</span></div>`;
}
