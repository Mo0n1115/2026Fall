import type { LatLng, Leg, Place, Route, TransitLeg } from '../../domain/types';

/*
 * ODsay searchPubTransPathT → 틈 Route.
 * Fields checked against the official guide (lab.odsay.com, 대중교통 길찾기 v1.8): trafficType
 * 1 subway / 2 bus / 3 walk, way, door, endExitNo, passStopList.stations[].stationName,
 * bus startArsID / startLocalStationID / lane[].busLocalBlID.
 * Only what the UI needs is read and anything missing is left out rather than guessed.
 */

interface OdsayStation { stationName?: string; x?: string | number; y?: string | number }
interface OdsayLane { name?: string; busNo?: string; busLocalBlID?: string; type?: number }

/** ODsay bus type codes (official guide). Codes not listed are left unnamed. */
const BUS_KIND: Record<number, string> = { 3: '마을', 4: '광역', 5: '공항', 6: '광역', 11: '간선', 12: '지선', 13: '순환', 14: '광역' };
const busKind = (l?: OdsayLane) => (/^N\d/.test(l?.busNo ?? '') ? '심야' : BUS_KIND[l?.type ?? -1]);
export interface OdsaySubPath {
  trafficType: 1 | 2 | 3; // 1 subway, 2 bus, 3 walk
  distance?: number;
  sectionTime?: number; // minutes
  stationCount?: number;
  lane?: OdsayLane[];
  startName?: string; startX?: number | string; startY?: number | string; startID?: number;
  endName?: string; endX?: number | string; endY?: number | string; endID?: number;
  way?: string;
  door?: string;
  endExitNo?: string;
  startExitX?: number | string; startExitY?: number | string;
  endExitX?: number | string; endExitY?: number | string;
  wayCode?: number;
  intervalTime?: number; // minutes
  passStopList?: { stations?: OdsayStation[] };
  startArsID?: string;
  startLocalStationID?: string;
  endArsID?: string;
  endLocalStationID?: string;
}
export interface OdsayPath {
  pathType: number;
  info: { totalTime: number; totalWalk?: number; mapObj?: string; busTransitCount?: number; subwayTransitCount?: number };
  subPath: OdsaySubPath[];
}
export interface OdsayResponse {
  result?: { path?: OdsayPath[] };
  error?: { code?: string; msg?: string; message?: string } | { code?: string; message?: string }[];
}

const num = (v: unknown) => (typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN);
const point = (x: unknown, y: unknown): LatLng | null => {
  const lng = num(x), lat = num(y);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
};
const station = (name: string) => (name.endsWith('역') ? name : `${name}역`);
const clean = (s: string | undefined) => (s && s !== 'null' ? s.trim() : undefined);

/** Error codes from the official ODsay guide (대중교통 길찾기 v1.8). */
const ODSAY_ERRORS: Record<string, string> = {
  '-98': '출발지와 목적지가 700m 이내로 가깝습니다. 걸어서 이동해 주세요.',
  '-99': '이 구간의 대중교통 경로를 찾지 못했습니다',
  '3': '출발지 근처에 정류장이 없습니다',
  '4': '목적지 근처에 정류장이 없습니다',
  '5': '출발지와 목적지 근처에 정류장이 없습니다',
  '6': '대중교통 길찾기를 지원하지 않는 지역입니다',
  '-8': '경로를 검색하지 못했습니다. 장소를 다시 골라 주세요.',
  '-9': '경로를 검색하지 못했습니다. 장소를 다시 골라 주세요.',
  '500': '경로 서버에 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.',
  '429': '오늘 경로 검색 한도를 다 썼습니다. 내일 다시 검색해 주세요.',
};

export class OdsayError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** Throws OdsayError for ODsay error payloads. */
export function odsayRoutes(res: OdsayResponse, origin: Place, destination: Place): Route[] {
  if (res.error) {
    const e = Array.isArray(res.error) ? res.error[0] : res.error;
    const code = String(e?.code ?? 'unknown');
    const detail = e as { msg?: string; message?: string } | undefined;
    const msg = detail?.msg || detail?.message || '경로를 검색하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    throw new OdsayError(code, ODSAY_ERRORS[code] ?? msg);
  }
  const paths = res.result?.path ?? [];
  return paths.flatMap((p, i) => {
    const route = toRoute(p, i, origin, destination);
    return route ? [route] : [];
  });
}

function toRoute(p: OdsayPath, index: number, origin: Place, destination: Place): Route | null {
  const id = `odsay:${index}:${p.info.mapObj ?? p.pathType}`;
  // First pass: transit legs with their own coordinates.
  const transit: (TransitLeg | null)[] = p.subPath.map((sp, j) => {
    if (sp.trafficType === 3) return null;
    const mode = sp.trafficType === 1 ? 'SUBWAY' : 'BUS';
    const start = point(sp.startX, sp.startY);
    const end = point(sp.endX, sp.endY);
    if (!start || !end) return null;
    const stops = (sp.passStopList?.stations ?? []).map((s) => point(s.x, s.y)).filter((x): x is LatLng => !!x);
    const stopNames = (sp.passStopList?.stations ?? []).map((s) => clean(s.stationName)).filter((n): n is string => !!n);
    // Name and position kept together; with a gap the list would be off by one, so it is dropped.
    const listed = (sp.passStopList?.stations ?? []).flatMap((s) => {
      const name = clean(s.stationName);
      const position = point(s.x, s.y);
      return name && position ? [{ name, position }] : [];
    });
    const stopList = listed.length >= 2 && listed.length === sp.passStopList!.stations!.length ? listed : undefined;
    const lanes = (sp.lane ?? []).map((l) => (mode === 'SUBWAY' ? clean(l.name)?.replace(/^수도권\s*|\./g, '') : clean(l.busNo))).filter(Boolean);
    const name = (n?: string) => (n ? (mode === 'SUBWAY' ? station(n) : n) : mode === 'SUBWAY' ? '역' : '정류장');
    const local = clean(sp.startLocalStationID) ?? '';
    // Incheon (3…) is left out while its service answers only errors; add it back here, /api/arrivals/bus still knows it.
    const regionId = /^2\d{8}$/.test(local) ? local : undefined;
    return {
      mode,
      busKind: mode === 'BUS' ? busKind(sp.lane?.[0]) : undefined,
      line: mode === 'BUS' ? `${lanes.slice(0, 3).join(', ') || '버스'}${lanes.length > 3 ? ' 외' : ''}` : lanes[0] ?? '지하철',
      headsign: mode === 'SUBWAY' ? clean(sp.way) ?? '' : '',
      stops: Math.max(1, sp.stationCount ?? 1),
      duration: Math.max(60, (sp.sectionTime ?? 0) * 60),
      distance: Math.round(sp.distance ?? 0),
      from: { id: `odsay:${mode}:${sp.startID ?? `${j}s`}`, name: name(sp.startName), position: start },
      to: { id: `odsay:${mode}:${sp.endID ?? `${j}e`}`, name: name(sp.endName), position: end },
      path: stops.length >= 2 ? stops : [start, end],
      congestion: null, // filled from statistics / real-time data by the provider
      boardAt: (mode === 'SUBWAY' && point(sp.startExitX, sp.startExitY)) || undefined,
      alightAt: (mode === 'SUBWAY' && point(sp.endExitX, sp.endExitY)) || undefined,
      exit: mode === 'SUBWAY' ? clean(sp.endExitNo) : undefined,
      fastDoor: mode === 'SUBWAY' ? clean(sp.door) : undefined,
      stopNames: mode === 'SUBWAY' && stopNames.length >= 2 ? stopNames : undefined,
      stopList,
      interval: num(sp.intervalTime) > 0 ? num(sp.intervalTime) : undefined,
      wayCode: mode === 'SUBWAY' ? sp.wayCode : undefined,
      alightArsId: mode === 'BUS' && /^(1|$)/.test(clean(sp.endLocalStationID) ?? '') ? clean(sp.endArsID)?.replace(/\D/g, '').match(/^\d{5}$/)?.[0] : undefined,
      busStop:
        mode === 'BUS'
          ? {
              // ODsay may format ARS numbers as "02-145"; regional APIs use digits only.
              arsId: local && !local.startsWith('1') ? undefined : clean(sp.startArsID)?.replace(/\D/g, '') || undefined,
              regionId,
              routeIds: (sp.lane ?? []).map((l) => clean(l.busLocalBlID)).filter((x): x is string => !!x),
              routeNames: (sp.lane ?? []).map((l) => clean(l.busNo)).filter((x): x is string => !!x),
              lanes: (sp.lane ?? []).flatMap((l) => {
                const id = clean(l.busLocalBlID), no = clean(l.busNo);
                return id && no ? [{ id, name: no, kind: busKind(l) }] : [];
              }),
            }
          : undefined,
    };
  });
  // A ride without its place would leave a hole in the directions.
  if (!transit.some(Boolean) || p.subPath.some((sp, j) => sp.trafficType !== 3 && !transit[j])) return null;

  // info.mapObj lists one geometry segment per ride, in order.
  const segments = p.info.mapObj?.split('@') ?? [];
  if (segments.length === p.subPath.filter((sp) => sp.trafficType !== 3).length) {
    let n = 0;
    p.subPath.forEach((sp, j) => {
      if (sp.trafficType === 3) return;
      const segment = segments[n++];
      if (transit[j]) transit[j]!.lane = segment;
    });
  }

  // Second pass: walks connect the surrounding points; zero-length in-station walks are dropped.
  const legs: Leg[] = [];
  p.subPath.forEach((sp, j) => {
    const t = transit[j];
    if (t) return void legs.push(t);
    if (sp.trafficType !== 3) return;
    const prev = [...transit.slice(0, j)].reverse().find(Boolean) ?? null;
    const next = transit.slice(j + 1).find(Boolean) ?? null;
    const from = prev ? prev.to : origin;
    const to = next ? next.from : destination;
    const distance = Math.round(sp.distance ?? 0);
    const duration = (sp.sectionTime ?? 0) * 60;
    if (distance <= 0 && duration <= 0) return;
    legs.push({ mode: 'WALK', from, to, distance, duration: Math.max(30, duration), path: [from.position, to.position] });
  });
  // Make sure the route starts at the origin and ends at the destination.
  const first = legs[0]!, last = legs.at(-1)!;
  if (first.mode !== 'WALK') legs.unshift({ mode: 'WALK', from: origin, to: first.from, distance: 0, duration: 30, path: [origin.position, first.from.position] });
  if (last.mode !== 'WALK') legs.push({ mode: 'WALK', from: last.to, to: destination, distance: 0, duration: 30, path: [last.to.position, destination.position] });

  const rides = legs.filter((l) => l.mode !== 'WALK').length;
  return {
    id,
    legs,
    duration: p.info.totalTime * 60,
    transfers: Math.max(0, rides - 1),
    walkDistance: Math.round(p.info.totalWalk ?? legs.reduce((s, l) => s + (l.mode === 'WALK' ? l.distance : 0), 0)),
    source: 'forecast',
  };
}
