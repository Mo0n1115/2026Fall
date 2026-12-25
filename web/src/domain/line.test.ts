import { describe, expect, it } from 'vitest';
import { lineName, turnsOff } from './line';

describe('lineName', () => {
  it('writes a line as the real-time sources do', () => {
    expect(['수도권 9호선(급행)', '수도권 수인.분당선', '경의중앙선', '공항철도'].map(lineName)).toEqual(['9호선', '수인분당선', '경의중앙선', '공항철도']);
  });
});

describe('turnsOff', () => {
  it('knows the arms of lines 1 and 5', () => {
    expect(turnsOff('5호선', '강동', '마천')).toBe(false);
    expect(turnsOff('5호선', '미사역', '마천행')).toBe(true);
    expect(turnsOff('1호선', '광명', '신창')).toBe(true);
    expect(turnsOff('1호선', '금천구청', '광명')).toBe(false);
    expect(turnsOff('1호선', '오산', '서동탄')).toBe(true);
    expect(turnsOff('2호선', '강남', '성수')).toBe(false);
  });
});
