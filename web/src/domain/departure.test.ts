import { describe, expect, it } from 'vitest';
import { departureLabel, fromInput, isLater, suggested, toInput } from './departure';

const now = new Date(2026, 11, 25, 22, 47).getTime();
describe('departure time', () => {
  it('survives the input field', () => {
    expect(fromInput(toInput(now))).toBe(now);
    expect(fromInput('')).toBeNull();
    expect(fromInput('2026-13-45T99:00')).toBeNull();
  });
  it('suggests a round time ahead', () => expect(toInput(suggested(now))).toBe('2026-12-25T23:20'));
  it('names the day', () => {
    expect(departureLabel(now, now)).toMatch(/^오늘 /);
    expect(departureLabel(now + 2 * 3600_000, now)).toMatch(/^내일 /);
    expect(departureLabel(now + 3 * 86_400_000, now)).toMatch(/^12월 28일\(월\) /);
  });
  it('is later only beyond what live arrivals cover', () => {
    expect([isLater(now, now), isLater(now + 9 * 60_000, now), isLater(now + 11 * 60_000, now)]).toEqual([false, false, true]);
  });
});
