import type { ArrivalSnapshot } from './types';

export type ArrivalState =
  | { kind: 'countdown'; seconds: number; text: string }
  | { kind: 'due'; text: string }
  | { kind: 'stale'; text: string }
  | { kind: 'unknown'; text: string };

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
  if (!snapshot || !vehicle || !Number.isFinite(vehicle.arrivalAt) || !(snapshot.validForMs > 0))
    return { kind: 'unknown', text: '정보 없음' };
  const age = now - snapshot.observedAt;
  if (age < 0) return { kind: 'unknown', text: '시각 확인 필요' };
  if (age >= snapshot.validForMs) return { kind: 'stale', text: '갱신 필요' };
  const seconds = Math.ceil((vehicle.arrivalAt - now) / 1000);
  if (seconds <= 0) return { kind: 'due', text: '곧 도착 · 확인 필요' };
  return { kind: 'countdown', seconds, text: formatCountdown(seconds) };
}
