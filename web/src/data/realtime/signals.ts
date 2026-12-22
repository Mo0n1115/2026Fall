/** Shape returned by /api/signals (see server/signals.ts). Reference information only. */
export type Phase = 'go' | 'clear' | 'stop' | 'unknown';
export interface PedSignal { dir: string; label: string; phase: Phase; remaining: number | null }
export interface SignalIntersection {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distance: number;
  observedAt: number | null;
  signals: PedSignal[];
}
export interface SignalsPayload { observedAt: number; intersections: SignalIntersection[]; upstreamError?: string }

/**
 * Seconds left now for one signal. Counts down from the controller's timestamp when it is recent,
 * else from when we received the data; null when unknown.
 */
export function secondsLeft(s: PedSignal, observedAt: number | null, receivedAt: number, now: number): number | null {
  if (s.remaining === null) return null;
  const base = observedAt !== null && Math.abs(receivedAt - observedAt) < 30_000 ? observedAt : receivedAt;
  return Math.max(0, Math.round(s.remaining - (now - base) / 1000));
}

const PHASE_WORD: Record<Phase, string> = { go: '보행', clear: '깜빡', stop: '대기', unknown: '정보 없음' };

/** Badge markup shared by the Kakao and Leaflet maps (words as well as colour). */
export function signalBadgeHtml(i: SignalIntersection, receivedAt: number, now: number): string {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const chips = i.signals
    .map((s) => {
      const left = secondsLeft(s, i.observedAt, receivedAt, now);
      const time = left === null ? '' : left === 0 && s.phase !== 'unknown' ? ' 전환 중' : ` ${left}초`;
      return `<span class="sig-chip ${s.phase}">${esc(s.label)} ${PHASE_WORD[s.phase]}${time}</span>`;
    })
    .join('');
  return `<div class="sig-badge" role="img" aria-label="${esc(i.name)} 보행 신호"><b class="sig-name">🚦 ${esc(i.name)}</b>${chips}</div>`;
}
