import { describe, expect, it } from 'vitest';
import { inkOn, subwayColor } from './lineColors';

describe('subwayColor', () => {
  it('tells apart lines with similar names', () => {
    expect(subwayColor('4호선')).toBe('#00a5de');
    expect(subwayColor('인천 1호선')).toBe('#7ca8d5');
    expect(subwayColor('신분당선')).toBe('#d4003b');
    expect(subwayColor('수인·분당선')).toBe('#f5a200');
    expect(subwayColor('부산 김해선')).toBeUndefined();
  });
});

it('writes black on pale lines and white on dark ones', () => {
  expect(['4호선', '9호선', '경의중앙선'].map((l) => inkOn(subwayColor(l)))).toEqual(['#111', '#111', '#111']);
  expect(['1호선', '신분당선'].map((l) => inkOn(subwayColor(l)))).toEqual(['#fff', '#fff']);
  expect(inkOn(undefined)).toBeUndefined();
});
