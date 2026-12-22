import { describe, expect, it } from 'vitest';
import { secondsLeft, signalBadgeHtml, type SignalIntersection } from './signals';

const i: SignalIntersection = {
  id: '1', name: '이촌역앞<', lat: 37.5, lng: 126.9, distance: 40, ageMs: 2_000,
  signals: [
    { dir: 'nt', label: '북', phase: 'go', remaining: 23.5 },
    { dir: 'et', label: '동', phase: 'stop', remaining: 2 },
    { dir: 'st', label: '남', phase: 'clear', remaining: null },
  ],
};

describe('signal countdown', () => {
  it('subtracts the age at the server and the time since receipt', () => {
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_000_000)).toBe(22);
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_008_000)).toBe(14);
    expect(secondsLeft(i.signals[2]!, 2_000, 1_000_000, 1_000_000)).toBeNull();
  });
  it('hides states that are too old or undated', () => {
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_020_000)).toBeNull();
    expect(secondsLeft(i.signals[0]!, null, 1_000_000, 1_000_000)).toBeNull();
    expect(signalBadgeHtml(i, 1_000_000, 1_020_000)).toContain('북 정보 없음');
  });
  it('renders words, escapes names and drops the colour once a countdown ends', () => {
    const html = signalBadgeHtml(i, 1_000_000, 1_000_000);
    expect(html).toContain('북 보행 22초');
    expect(html).toContain('남 깜빡</span>');
    expect(html).toContain('이촌역앞&lt;');
    expect(html).not.toContain('동 대기');
    expect(html).toContain('sig-chip unknown">동 전환 중');
  });
});
