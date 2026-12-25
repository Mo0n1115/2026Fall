import { describe, expect, it } from 'vitest';
import { mergeSignals, secondsLeft, signalBadgeHtml, signalMarkers, signalReasons, type SignalIntersection } from './signals';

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
  it('runs a countdown that arrived fresh until it ends, without asking again', () => {
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_020_000)).toBe(2);
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_025_000)).toBe(0);
  });
  it('hides states that are too old or undated', () => {
    expect(secondsLeft(i.signals[0]!, 16_000, 1_000_000, 1_000_000)).toBeNull();
    expect(secondsLeft(i.signals[0]!, 2_000, 1_000_000, 1_061_000)).toBeNull();
    expect(secondsLeft(i.signals[1]!, 2_000, 1_000_000, 1_020_000)).toBeNull();
    expect(secondsLeft(i.signals[0]!, null, 1_000_000, 1_000_000)).toBeNull();
    expect(signalBadgeHtml(i, 1_000_000, 1_061_000)).toContain('서쪽 정보 없음');
  });
  it('renders words, escapes names and drops the colour once a countdown ends', () => {
    const html = signalBadgeHtml(i, 1_000_000, 1_000_000);
    expect(html).toContain('서쪽 초록불 22초');
    expect(html).toContain('동쪽 깜빡임</span>');
    expect(html).toContain('이촌역앞&lt;');
    expect(html).not.toContain('북쪽 빨간불');
    expect(html).toContain('sig-chip unknown">북쪽 전환 중');
  });
});

describe('mergeSignals', () => {
  it('ages a fast answer by the time it waited for a slow one', () => {
    const slow = { ...i, id: '2' };
    const merged = mergeSignals([{ arrivedAt: 10_500, intersections: [i] }, { arrivedAt: 18_000, intersections: [slow] }], 18_000);
    expect(merged.map((m) => [m.id, m.ageMs])).toEqual([['1', 9_500], ['2', 2_000]]);
  });
  it('keeps the youngest copy of a junction', () => {
    const merged = mergeSignals([{ arrivedAt: 0, intersections: [i] }, { arrivedAt: 5_000, intersections: [i] }], 5_000);
    expect(merged.map((m) => m.ageMs)).toEqual([2_000]);
  });
});

describe('signalMarkers', () => {
  it('draws a bare dot on every crosswalk when signals are not being followed', () => {
    const [m] = signalMarkers(undefined, [[[37.5, 127], [37.5001, 127]]]);
    expect(m!.html).not.toContain('sig-chip');
  });
  const j: SignalIntersection = { id: 'j', name: 'j', lat: 37.5, lng: 127, distance: 0, ageMs: 0, signals: [{ dir: 'nt', label: '북', phase: 'go', remaining: 20 }, { dir: 'et', label: '동', phase: 'stop', remaining: 20 }] };
  // North–south crosswalk 25 m west of the centre.
  const crossing: [number, number][] = [[37.49993, 126.99972], [37.50007, 126.99972]];
  const at = (junctions: { id: string; lat: number; lng: number }[]) => signalMarkers({ intersections: [j], junctions, asked: [crossing], lights: null, receivedAt: 0, now: 0 }, [crossing]);
  it('shows the crosswalk time and hides that junction badge', () => {
    expect(at([j]).map((m) => m.onCrosswalk)).toEqual([true]);
  });
  it('gives up when a neighbour without data is also in reach', () => {
    const [dot, badge] = at([j, { id: 'k', lat: 37.5, lng: 126.9994 }]);
    expect(badge!.onCrosswalk).toBe(false);
    expect(dot!.html).toContain('>–<'); // the dot stays, without a time
  });
});

describe('signalReasons', () => {
  const line: [number, number][] = [[37.49993, 126.99972], [37.50007, 126.99972]];
  const point: [number, number] = [37.5, 126.99972];
  const j: SignalIntersection = { id: 'j', name: '시험', lat: 37.5, lng: 127, distance: 0, ageMs: 0, signals: [{ dir: 'nt', label: '북', phase: 'go', remaining: 20 }] };
  const why = (intersections: SignalIntersection[], junctions: { id: string; lat: number; lng: number; name?: string }[], receivedAt = 1) =>
    signalReasons([point], { intersections, junctions, asked: [line], lights: null, receivedAt, now: 1 }, 'HTTP 502').join();
  it('names the cause, and says nothing when there is a time', () => {
    expect(why([j], [j])).toBe('');
    expect(why([], [])).toContain('제공되지 않습니다');
    expect(why([], [j])).toContain('들어오지 않습니다');
    expect(why([j], [j, { id: 'k', lat: 37.5, lng: 126.9994 }])).toContain('두 곳');
    expect(why([{ ...j, signals: [{ ...j.signals[0]!, dir: 'et' }] }], [j])).toContain('확실하지');
    expect(why([], [], 0)).toContain('HTTP 502');
  });
});
