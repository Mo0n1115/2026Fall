// With .js, because the server functions load this file too.
import { stationKey } from './trainTracking.js';

/**
 * A line's name as the real-time and timetable sources write it. The route provider marks express rides
 * and writes some names its own way: "수도권 9호선(급행)" → "9호선", "수인.분당선" → "수인분당선".
 */
export const lineName = (line: string) => line.replace(/\(.*?\)/g, '').replace(/[\s.·]/g, '').replace(/^수도권/, '');

export const isExpress = (text: string) => /급행|특급|직통|ITX/.test(text);

const set = (names: string) => new Set(names.split(' '));
/** Lines that split: the stations of each arm after the fork. */
const ARMS: Record<string, Set<string>[]> = {
  '1호선': [
    set('구일 개봉 오류동 온수 역곡 소사 부천 중동 송내 부개 부평 백운 동암 간석 주안 도화 제물포 도원 동인천 인천'),
    set('가산디지털단지 독산 금천구청 석수 관악 안양 명학 금정 군포 당정 의왕 성균관대 화서 수원 세류 병점 세마 오산대 오산 진위 송탄 서정리 평택지제 지제 평택 성환 직산 두정 천안 봉명 쌍용 아산 탕정 배방 온양온천 신창 광명 서동탄'),
  ],
  '5호선': [
    set('둔촌동 올림픽공원 방이 오금 개롱 거여 마천'),
    set('길동 굽은다리 명일 고덕 상일동 강일 미사 하남풍산 하남시청 하남검단산'),
  ],
};
/** Dead ends off an arm: the train never comes to the stations beyond the fork. */
const SPURS: Record<string, { end: string; beyond: Set<string> }[]> = {
  '1호선': [
    { end: '광명', beyond: set('석수 관악 안양 명학 금정 군포 당정 의왕 성균관대 화서 수원 세류 병점 세마 오산대 오산 진위 송탄 서정리 평택지제 지제 평택 성환 직산 두정 천안 봉명 쌍용 아산 탕정 배방 온양온천 신창 서동탄') },
    { end: '서동탄', beyond: set('세마 오산대 오산 진위 송탄 서정리 평택지제 지제 평택 성환 직산 두정 천안 봉명 쌍용 아산 탕정 배방 온양온천 신창') },
  ],
};

/** Whether a train to `terminal` turns off before `to`, onto another arm of the line. */
export function turnsOff(line: string, to: string, terminal: string): boolean {
  const name = lineName(line), here = stationKey(to), end = stationKey(terminal.replace(/행$/, ''));
  const arm = (s: string) => (ARMS[name] ?? []).findIndex((a) => a.has(s));
  if (arm(here) >= 0 && arm(end) >= 0 && arm(here) !== arm(end)) return true;
  return (SPURS[name] ?? []).some((s) => (end === s.end && s.beyond.has(here)) || (here === s.end && end !== s.end && s.beyond.has(end)));
}
