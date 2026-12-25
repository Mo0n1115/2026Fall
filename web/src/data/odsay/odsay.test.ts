import { describe, expect, it } from 'vitest';
import { buildSteps } from '../../domain/guidance';
import type { Place } from '../../domain/types';
import { OdsayError, odsayRoutes, type OdsayResponse } from './odsay';

const origin: Place = { id: 'o', name: '서울역', position: [37.5547, 126.9707] };
const destination: Place = { id: 'd', name: '잠실', position: [37.5133, 127.1001] };

// Shaped after ODsay's documented searchPubTransPathT response (values made up).
const sample: OdsayResponse = {
  result: {
    path: [
      {
        pathType: 1,
        info: { totalTime: 41, totalWalk: 520, mapObj: '2:2:201:216@8:2:801:810', subwayTransitCount: 2 },
        subPath: [
          { trafficType: 3, distance: 300, sectionTime: 5 },
          {
            trafficType: 1, distance: 9800, sectionTime: 20, stationCount: 9,
            lane: [{ name: '수도권 4호선' }], startName: '서울역', startX: 126.9723, startY: 37.5534, startID: 426,
            endName: '동대문역사문화공원', endX: 127.0075, endY: 37.5653, endID: 422, way: '당고개', door: '4-1',
            passStopList: { stations: [{ stationName: '서울역', x: '126.9723', y: '37.5534' }, { stationName: '회현', x: '126.99', y: '37.56' }, { stationName: '동대문역사문화공원', x: '127.0075', y: '37.5653' }] },
          },
          { trafficType: 3, distance: 0, sectionTime: 0 },
          {
            trafficType: 1, distance: 11000, sectionTime: 14, stationCount: 10,
            lane: [{ name: '수도권 2호선' }], startName: '동대문역사문화공원', startX: 127.0075, startY: 37.5653, startID: 205,
            endName: '잠실', endX: 127.1002, endY: 37.5132, endID: 216, way: '잠실', door: 'null', endExitNo: '7',
          },
          { trafficType: 3, distance: 220, sectionTime: 3 },
        ],
      },
      {
        pathType: 2,
        info: { totalTime: 55, totalWalk: 300, mapObj: 'bus' },
        subPath: [
          { trafficType: 3, distance: 150, sectionTime: 2 },
          {
            trafficType: 2, distance: 15000, sectionTime: 50, stationCount: 30,
            lane: [{ busNo: '2412', busLocalBlID: '100100391' }, { busNo: '341' }], startName: '서울역버스환승센터', startX: '126.972', startY: '37.555',
            startArsID: '02-145', startLocalStationID: '101000002',
            endName: '잠실역', endX: '127.1', endY: '37.514',
          },
          { trafficType: 3, distance: 150, sectionTime: 3 },
        ],
      },
    ],
  },
};

describe('odsayRoutes', () => {
  const [subway, bus] = odsayRoutes(sample, origin, destination);

  it('maps subway paths with direction, fast door, exit and station geometry', () => {
    expect(subway!.duration).toBe(41 * 60);
    expect(subway!.walkDistance).toBe(520);
    expect(subway!.transfers).toBe(1);
    expect(subway!.legs.map((l) => l.mode)).toEqual(['WALK', 'SUBWAY', 'SUBWAY', 'WALK']); // 0 m in-station walk dropped
    const first = subway!.legs[1]!;
    expect(first).toMatchObject({ line: '4호선', headsign: '당고개', fastDoor: '4-1', stops: 9 });
    expect(first.path).toHaveLength(3);
    expect(first.mode === 'SUBWAY' && first.stopNames).toEqual(['서울역', '회현', '동대문역사문화공원']);
    expect(subway!.legs[2]).toMatchObject({ line: '2호선', exit: '7', fastDoor: undefined });
    expect(subway!.legs[0]!.from).toBe(origin);
    expect(subway!.legs.at(-1)!.to).toBe(destination);
  });

  it('maps buses with numeric strings and several lanes', () => {
    expect(bus!.legs[1]).toMatchObject({ mode: 'BUS', line: '2412, 341', headsign: '' });
    expect(bus!.legs[1]!.from.position).toEqual([37.555, 126.972]);
    expect(bus!.legs[1]!.mode === 'BUS' && bus!.legs[1]!.busStop).toEqual({
      arsId: '02145',
      regionId: undefined,
      routeIds: ['100100391'],
      routeNames: ['2412', '341'],
      lanes: [{ id: '100100391', name: '2412', kind: undefined }],
    });
  });

  it('never takes a stop outside Seoul for the Seoul stop with the same number', () => {
    const at = (startLocalStationID: string) => {
      const res = { result: { path: [{ pathType: 2, info: { totalTime: 10, payment: 1 }, subPath: [{ trafficType: 2, sectionTime: 10, distance: 900, stationCount: 2, lane: [{ busNo: '13-4', busLocalBlID: '200000185', type: 11 }], startName: 'a', startX: 127, startY: 37.2, endName: 'b', endX: 127.01, endY: 37.21, startArsID: '03015', startLocalStationID }] }] } };
      const leg = odsayRoutes(res as unknown as OdsayResponse, origin, destination)[0]!.legs.find((l) => l.mode === 'BUS');
      return leg?.mode === 'BUS' ? [leg.busStop!.arsId, leg.busStop!.regionId] : null;
    };
    expect(at('202000208')).toEqual([undefined, '202000208']);
    expect(at('365000292')).toEqual([undefined, undefined]); // Incheon: off for now, and never asked as a Seoul stop
    expect(at('102000208')).toEqual(['03015', undefined]);
    expect(at('DJB8001793')).toEqual([undefined, undefined]);
  });

  it('leaves crowding to the provider and produces usable guidance', () => {
    expect(subway!.legs[1]!.mode === 'SUBWAY' && subway!.legs[1]!.congestion).toBeNull();
    const steps = buildSteps(subway!);
    expect(steps[1]!.details).toEqual(['서울역 · 당고개 방면', '지하철']);
    expect(steps.map((s) => s.kind)).toEqual(['walk', 'board', 'ride', 'board', 'ride', 'walk', 'arrive']);
    expect(buildSteps(bus!)[1]!.details[0]).toBe('서울역버스환승센터');
  });

  it('turns ODsay errors into readable messages', () => {
    expect(() => odsayRoutes({ error: { code: '-98', msg: '출, 도착지가 700m이내입니다.' } }, origin, destination)).toThrow(/700m/);
    expect(() => odsayRoutes({ error: [{ code: '500', message: '서버 오류' }] }, origin, destination)).toThrow(OdsayError);
    expect(() => odsayRoutes({ error: { code: '6', msg: '서비스 지역이 아닙니다.' } }, origin, destination)).toThrow(/지원하지 않는 지역/);
  });
});

describe('a ride without its place', () => {
  it('drops the whole route rather than leave a hole in the directions', () => {
    const broken = structuredClone(sample);
    const before = odsayRoutes(sample, origin, destination).length;
    delete (broken.result!.path![0]!.subPath[1] as { startX?: unknown }).startX;
    expect(odsayRoutes(broken, origin, destination)).toHaveLength(before - 1);
  });
});
