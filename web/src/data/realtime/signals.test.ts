import { describe, expect, it } from 'vitest';
import { secondsLeft, signalBadgeHtml, type SignalIntersection } from './signals';

const i: SignalIntersection = {
  id: '1', name: '이촌역앞<', lat: 37.5, lng: 126.9, distance: 40, observedAt: 1_000_000,
  signals: [
    { dir: 'nt', label: '북', phase: 'go', remaining: 23.5 },
    { dir: 'et', label: '동', phase: 'stop', remaining: 2 },
    { dir: 'st', label: '남', phase: 'clear', remaining: null },
  ],
};

describe('signal countdown', () => {
  it('counts down from the controller time when it is recent, else from receipt', () => {
    expect(secondsLeft(i.signals[0]!, 1_000_000, 1_002_000, 1_010_000)).toBe(14);
    expect(secondsLeft(i.signals[0]!, 900_000, 1_000_000, 1_005_000)).toBe(19);
    expect(secondsLeft(i.signals[1]!, 1_000_000, 1_000_000, 1_010_000)).toBe(0);
    expect(secondsLeft(i.signals[2]!, 1_000_000, 1_000_000, 1_000_000)).toBeNull();
  });
  it('renders words with colours and escapes names', () => {
    const html = signalBadgeHtml(i, 1_000_000, 1_000_000);
    expect(html).toContain('북 보행 24초');
    expect(html).toContain('동 대기 2초');
    expect(html).toContain('남 깜빡</span>');
    expect(html).toContain('이촌역앞&lt;');
    expect(signalBadgeHtml(i, 1_000_000, 1_010_000)).toContain('동 대기 전환 중');
  });
});
