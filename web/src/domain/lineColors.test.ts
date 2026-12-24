import { describe, expect, it } from 'vitest';
import { subwayColor } from './lineColors';

describe('subwayColor', () => {
  it('tells apart lines with similar names', () => {
    expect(subwayColor('4호선')).toBe('#00a5de');
    expect(subwayColor('인천 1호선')).toBe('#7ca8d5');
    expect(subwayColor('신분당선')).toBe('#d4003b');
    expect(subwayColor('수인·분당선')).toBe('#f5a200');
    expect(subwayColor('부산 김해선')).toBeUndefined();
  });
});
