import { describe, expect, it } from 'vitest';
import { nextDelay } from './signalPoll';
import type { SignalIntersection } from './signals';

const at = (remaining: number | null): SignalIntersection[] => [
  { id: '1', name: 'a', lat: 0, lng: 0, distance: 0, ageMs: 1000, signals: [{ dir: 'et', label: '동', phase: 'go', remaining }] },
];

describe('nextDelay', () => {
  it('asks every 8 s, sooner at a change, never under 3 s', () => {
    expect(nextDelay([], 0)).toBe(8000);
    expect(nextDelay(at(60), 0)).toBe(8000);
    expect(nextDelay(at(6), 0)).toBe(5500);
    expect(nextDelay(at(1), 0)).toBe(3000);
    expect(nextDelay(at(null), 0)).toBe(8000);
  });
});
