import type { ArrivalSnapshot } from './types';

export type ArrivalState =
  | { kind: 'countdown'; seconds: number; text: string }
  | { kind: 'message'; text: string }
  | { kind: 'due'; text: string }
  | { kind: 'stale'; text: string }
  | { kind: 'unknown'; text: string };

/** Tolerated difference between the data's clock and ours. */
export const CLOCK_SKEW_MS = 5_000;

export function formatCountdown(seconds: number): string {
  if (seconds < 60) return `${seconds}초`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m}분 ${String(s).padStart(2, '0')}초` : `${m}분`;
}

/**
 * Remaining time to a vehicle, always recomputed from the absolute arrival time so that
 * returning to a backgrounded tab shows the right value. A passed time is "due", not "arrived".
 */
export function arrivalState(snapshot: ArrivalSnapshot | null | undefined, index: number, now: number): ArrivalState {
  const vehicle = snapshot?.vehicles[index];
  if (!snapshot || !vehicle || !(snapshot.validForMs > 0)) return { kind: 'unknown', text: '정보 없음' };
  if (!Number.isFinite(vehicle.arrivalAt)) {
    const fresh = now - snapshot.observedAt < snapshot.validForMs;
    return vehicle.message && fresh ? { kind: 'message', text: vehicle.message } : { kind: fresh ? 'unknown' : 'stale', text: fresh ? '정보 없음' : '갱신 필요' };
  }
  const age = now - snapshot.observedAt;
  // A snapshot a few seconds "in the future" is just tick timing / clock skew; more is an error.
  if (age < -CLOCK_SKEW_MS) return { kind: 'unknown', text: '시각 확인 필요' };
  if (age >= snapshot.validForMs) return { kind: 'stale', text: '갱신 필요' };
  const seconds = Math.ceil((vehicle.arrivalAt - now) / 1000);
  if (seconds <= 0) return { kind: 'due', text: '곧 도착 · 확인 필요' };
  return { kind: 'countdown', seconds, text: formatCountdown(seconds) };
}
