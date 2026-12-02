import { describe, expect, it } from 'vitest';
import { arrivalState, formatCountdown } from './arrivals';

const snap = { source: 'demo' as const, observedAt: 1_000, validForMs: 120_000, vehicles: [{ id: 'a', arrivalAt: 62_000 }] };

describe('arrivalState', () => {
  it('counts down from the absolute time, rounding seconds up', () => {
    expect(arrivalState(snap, 0, 1_000)).toMatchObject({ kind: 'countdown', seconds: 61 });
    expect(arrivalState(snap, 0, 1_501)).toMatchObject({ seconds: 61 });
    expect(arrivalState(snap, 0, 32_000).text).toBe('30초');
  });
  it('does not claim arrival once the time passes', () => {
    expect(arrivalState(snap, 0, 62_000).kind).toBe('due');
  });
  it('separates stale, missing and future-dated data', () => {
    expect(arrivalState(snap, 0, 121_000).kind).toBe('stale');
    expect(arrivalState(null, 0, 0).kind).toBe('unknown');
    expect(arrivalState(snap, 1, 2_000).kind).toBe('unknown');
    expect(arrivalState(snap, 0, -10_000).kind).toBe('unknown');
  });
  it('tolerates a few seconds of clock skew', () => {
    expect(arrivalState(snap, 0, 0).kind).toBe('countdown');
  });
  it('formats', () => {
    expect(formatCountdown(125)).toBe('2분 05초');
    expect(formatCountdown(120)).toBe('2분');
  });
  it('shows the provider message when there is no countdown', () => {
    const msg = { ...snap, vehicles: [{ id: 'm', arrivalAt: NaN, message: '전역 도착' }] };
    expect(arrivalState(msg, 0, 2_000)).toEqual({ kind: 'message', text: '전역 도착' });
    expect(arrivalState(msg, 0, 200_000).kind).toBe('stale');
  });
});
