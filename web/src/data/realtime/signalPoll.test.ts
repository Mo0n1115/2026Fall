import { describe, expect, it } from 'vitest';
import { nextDelay } from './signalPoll';
import type { SignalIntersection } from './signals';

const at = (remaining: number | null): SignalIntersection[] => [
  { id: '1', name: 'a', lat: 0, lng: 0, distance: 0, ageMs: 1000, signals: [{ dir: 'et', label: '동', phase: 'go', remaining }] },
];

describe('nextDelay', () => {
  it('waits for the end of a countdown, checking a long one on the way', () => {
    expect(nextDelay(at(21), 0)).toBe(20_500);
    expect(nextDelay(at(61), 0)).toBe(30_000);
    expect(nextDelay(at(300), 0)).toBe(50_000);
    expect(nextDelay(at(2), 0)).toBe(3000);
  });
  it('asks again shortly after a countdown ends, a few times', () => {
    expect(nextDelay(at(1), 0)).toBe(1500);
    expect(nextDelay(at(1), 4)).toBe(8000);
  });
  it('asks every 8 s without a countdown', () => {
    expect(nextDelay([], 0)).toBe(8000);
    expect(nextDelay(at(null), 0)).toBe(8000);
  });
});
