import { describe, expect, it } from 'vitest';
import { sampleSubway } from '../../../server/fixtures';
import { normalizeSubway } from '../../../server/subwayArrivals';
import type { TransitLeg } from '../../domain/types';
import { subwaySnapshot } from './subway';

const payload = { station: '강남', observedAt: Date.parse('2026-12-02T15:30:10+09:00'), trains: normalizeSubway(sampleSubway).trains };
const leg = (line: string, headsign: string) =>
  ({ mode: 'SUBWAY', line, headsign, from: { name: '강남역' }, to: { name: '도착역' } }) as unknown as TransitLeg;

describe('subwaySnapshot', () => {
  it('keeps only the same line and direction', () => {
    const s = subwaySnapshot(leg('2호선', '역삼'), payload)!;
    expect(s.source).toBe('realtime');
    expect(s.vehicles).toHaveLength(1);
    expect(s.vehicles[0]!.arrivalAt).toBe(Date.parse('2026-12-02T15:32:00+09:00'));
  });
  it('keeps message-only trains and orders imminent ones first', () => {
    const s = subwaySnapshot(leg('2호선', '교대'), payload)!;
    expect(Number.isNaN(s.vehicles[0]!.arrivalAt)).toBe(true);
    expect(s.vehicles[0]!.message).toBe('전역 도착 · 신도림행');
  });
  it('returns null rather than guess when the direction does not match', () => {
    expect(subwaySnapshot(leg('2호선', '잠실'), payload)).toBeNull();
    expect(subwaySnapshot(leg('2호선', ''), payload)).toBeNull();
    expect(subwaySnapshot(leg('3호선', '역삼'), payload)).toBeNull();
  });
  it('uses the next station from the stop list when ODsay way is a far station', () => {
    const l = { ...leg('2호선', '잠실'), stopNames: ['강남', '역삼', '선릉'] } as TransitLeg;
    expect(subwaySnapshot(l, payload)!.vehicles[0]!.trainNo).toBe('2241');
    const other = { ...leg('2호선', '잠실'), stopNames: ['강남', '교대'] } as TransitLeg;
    expect(subwaySnapshot(other, payload)!.vehicles[0]!.message).toMatch(/신도림행/);
  });

  it('matches other line names', () => {
    expect(subwaySnapshot(leg('신분당선', '양재'), payload)!.vehicles).toHaveLength(1);
  });
});

describe('express trains and split lines', () => {
  // As the live API writes them at 노량진 (2026-12-25).
  const train = (line: string, updown: string, heading: string, trainNo: string) => ({ line, updown, heading, terminal: heading.split('행 ')[0]!, express: /급행/.test(heading), seconds: 60, message: '', code: '99', trainNo, receivedAt: 0 });
  const at = { station: '노량진', observedAt: 0, trains: [
    train('9호선', '상행', '중앙보훈병원행 - 노들방면', 'local'),
    train('9호선', '상행', '중앙보훈병원행 - 노들방면 (급행)', 'express'),
    train('9호선', '하행', '김포공항행 - 샛강방면 (급행)', 'other-way'),
    train('1호선', '하행', '인천행 - 대방방면', 'incheon'),
    train('1호선', '하행', '신창행 - 대방방면', 'sinchang'),
    train('1호선', '하행', '광명행 - 대방방면', 'gwangmyeong'),
  ] };
  const ride = (line: string, stopNames: string[], wayCode: number) => ({ mode: 'SUBWAY', line, headsign: '', stopNames, wayCode, from: { name: stopNames[0] }, to: { name: stopNames.at(-1) } }) as unknown as TransitLeg;
  const got = (leg: TransitLeg) => subwaySnapshot(leg, at)?.vehicles.map((v) => v.trainNo);
  it('gives an express ride only expresses, although they pass the station their direction names', () => {
    expect(got(ride('9호선(급행)', ['노량진', '동작', '고속터미널'], 1))).toEqual(['express']);
  });
  it('gives a local ride no express, which may not stop where it ends', () => {
    expect(got(ride('9호선', ['노량진', '노들', '흑석'], 1))).toEqual(['local']);
  });
  it('leaves out trains that turn onto another arm', () => {
    expect(got(ride('1호선', ['노량진', '대방', '부천'], 2))).toEqual(['incheon']);
    expect(got(ride('1호선', ['노량진', '대방', '수원'], 2))).toEqual(['sinchang']);
    expect(got(ride('1호선', ['노량진', '대방', '영등포'], 2))).toHaveLength(3);
  });
});
