import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dayIndex, legStatistic, levelFromPercent, slotIndex, type CongestionTable } from './subwayCongestion';
import type { TransitLeg } from './types';

const table = JSON.parse(readFileSync(new URL('../../public/data/subway-congestion.json', import.meta.url), 'utf8')) as CongestionTable;
const kst = (iso: string) => Date.parse(`${iso}+09:00`);
const leg = (line: string, stopNames: string[], duration = 600) =>
  ({ mode: 'SUBWAY', line, duration, stopNames, from: { name: stopNames[0] }, to: { name: stopNames.at(-1) } }) as unknown as TransitLeg;
const raw = (line: string, name: string, dir: string, day: number, slot: number) => table.values[`${line}|${name}|${dir}`]![day * 39 + slot]!;

describe('time slots', () => {
  it('maps KST times to day types and 30-minute slots', () => {
    expect(dayIndex(kst('2026-12-02T08:10'))).toBe(0); // Wed
    expect(dayIndex(kst('2026-12-05T08:10'))).toBe(1); // Sat
    expect(dayIndex(kst('2026-12-06T08:10'))).toBe(2); // Sun
    expect(slotIndex(kst('2026-12-02T05:30'))).toBe(0);
    expect(slotIndex(kst('2026-12-02T08:10'))).toBe(5); // 8시00분
    expect(slotIndex(kst('2026-12-02T00:45'))).toBe(38);
    expect(slotIndex(kst('2026-12-02T03:00'))).toBeNull();
  });
});

describe('legStatistic', () => {
  it('uses the direction implied by station order (4호선 사당→총신대입구 = 상선)', () => {
    const c = legStatistic(leg('4호선', ['사당', '총신대입구']), kst('2026-12-02T08:05'), table)!;
    expect(c.source).toBe('statistic');
    expect(c.percent).toBe(raw('4호선', '사당', '상선', 0, 5));
    expect(c.basis).toBe('평일 8시00분 통계');
  });
  it('handles line 2 directions and the loop wrap', () => {
    const inner = legStatistic(leg('2호선', ['신도림', '대림', '구로디지털단지']), kst('2026-12-02T08:05'), table)!;
    expect(inner.percent).toBe(Math.round((raw('2호선', '신도림', '내선', 0, 5) + raw('2호선', '대림', '내선', 0, 5)) / 2));
    const wrap = legStatistic(leg('2호선', ['충정로', '시청']), kst('2026-12-02T08:05'), table)!;
    expect(wrap.percent).toBe(raw('2호선', '충정로', '외선', 0, 5));
  });
  it('matches names with 역 or parentheses and returns null for unknown lines', () => {
    expect(legStatistic(leg('1호선', ['서울역', '시청']), kst('2026-12-02T08:05'), table)!.percent).toBe(raw('1호선', '서울역', '상선', 0, 5));
    expect(legStatistic(leg('9호선', ['신논현', '언주']), kst('2026-12-02T08:05'), table)).toBeNull();
    expect(legStatistic(leg('2호선', ['강남', '역삼']), kst('2026-12-02T03:00'), table)).toBeNull();
  });
  it('maps percentages to levels with 34% as seats-full', () => {
    expect([20, 34, 35, 80, 81, 130, 131].map(levelFromPercent)).toEqual([1, 1, 2, 2, 3, 3, 4]);
  });
});
