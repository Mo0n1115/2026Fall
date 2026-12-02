import type { Leg, Mode } from '../domain/types';

export const mins = (seconds: number) => Math.max(1, Math.round(seconds / 60));
export const meters = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`);
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
export const modeName: Record<Mode, string> = { WALK: '도보', SUBWAY: '지하철', BUS: '버스' };
export const legLabel = (leg: Leg) => (leg.mode === 'WALK' ? '도보' : leg.line);
