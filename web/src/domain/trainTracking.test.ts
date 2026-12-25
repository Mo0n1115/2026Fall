import { describe, expect, it } from 'vitest';
import { stationKey, trainProgress } from './trainTracking';
import type { TransitLeg } from './types';

const leg = {
  mode: 'SUBWAY',
  line: '2호선',
  from: { name: '강남역' },
  to: { name: '잠실역' },
  stopNames: ['강남', '역삼', '선릉', '삼성', '종합운동장', '잠실새내', '잠실'],
} as unknown as TransitLeg;
const fix = (station: string, status: string) => ({ trainNo: '2241', station, status, receivedAt: 0 });

describe('trainProgress', () => {
  it('counts stops left to the alighting station', () => {
    expect(trainProgress(leg, fix('역삼', '1'))).toMatchObject({ kind: 'riding', text: '역삼 도착 · 하차까지 5정거장' });
  });
  it('warns one stop ahead, including after departing the previous station', () => {
    expect(trainProgress(leg, fix('잠실새내', '2')).kind).toBe('alight-next');
    expect(trainProgress(leg, fix('잠실', '3')).kind).toBe('alight-next');
  });
  it('says to get off when the train is at the alighting station', () => {
    expect(trainProgress(leg, fix('잠실', '1'))).toEqual({ kind: 'alight-now', text: '잠실역입니다. 지금 내리세요.', reached: 6, stopped: true });
  });
  it('flags trains outside the segment instead of guessing', () => {
    expect(trainProgress(leg, fix('교대', '1')).kind).toBe('elsewhere');
    expect(trainProgress(leg, fix('잠실', '2')).kind).toBe('elsewhere');
  });
  it('normalises station names across providers', () => {
    expect(stationKey('총신대입구(이수)역')).toBe('총신대입구');
    expect(stationKey('서울역')).toBe('서울');
  });
});

describe('trainProgress reached stop', () => {
  const ride = { mode: 'SUBWAY', stopNames: ['가', '나', '다', '라'], from: { name: '가' }, to: { name: '라' } } as unknown as Parameters<typeof trainProgress>[0];
  it('counts a station as reached only once the train is there', () => {
    const r = (status: string, station = '다') => {
      const p = trainProgress(ride, { trainNo: '1', station, status, receivedAt: null });
      return 'reached' in p ? [p.reached, p.stopped] : null;
    };
    expect(r('0')).toEqual([1, false]);
    expect(r('3')).toEqual([1, false]);
    expect(r('1')).toEqual([2, true]);
    expect(r('2')).toEqual([2, false]);
    expect(r('1', '라')).toEqual([3, true]);
    expect(r('1', '마')).toBeNull();
  });
});
