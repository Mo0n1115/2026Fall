import { describe, expect, it } from 'vitest';
import type { TransitLeg } from '../src/domain/types';
import { busSnapshot } from '../src/data/realtime/bus';
import { handleBusArrivals } from './busArrivals';
import { normalizeGyeonggi, normalizeIncheon } from './regionBus';

// Shaped after the official specifications; values made up except the Incheon sample.
const gyeonggi = (rows: unknown, resultCode: number | string = 0) => ({ response: { comMsgHeader: '', msgHeader: { queryTime: '2026-12-25 10:00:00.000', resultCode, resultMessage: '정상적으로 처리되었습니다.' }, msgBody: { busArrivalList: rows } } });
const city = { routeId: 200000185, routeName: '13-4', routeTypeCd: 13, routeDestName: '한일타운', staOrder: 12, flag: 'PASS', plateNo1: '경기70아0001', predictTime1: 3, predictTimeSec1: 170, locationNo1: 2, crowded1: 4, remainSeatCnt1: 0, lowPlate1: 1, vehId1: 200001, plateNo2: '경기70아0002', predictTime2: 12, predictTimeSec2: '', locationNo2: 8, crowded2: 1, remainSeatCnt2: -1, lowPlate2: 0, vehId2: 200002 };
const express = { ...city, routeId: 233000031, routeName: 7770, routeTypeCd: 11, crowded1: 1, remainSeatCnt1: 21, predictTime2: '', plateNo2: '' };
const incheon = `<ServiceResult><comMsgHeader/><msgHeader><resultCode>0</resultCode><resultMsg>정상적으로 처리되었습니다.</resultMsg></msgHeader><msgBody>
<itemList><ARRIVALESTIMATETIME>491</ARRIVALESTIMATETIME><BSTOPID>165000111</BSTOPID><BUSID>7231212</BUSID><CONGESTION>1</CONGESTION><LASTBUSYN>0</LASTBUSYN><LOW_TP_CD>0</LOW_TP_CD><REMAIND_SEAT>255</REMAIND_SEAT><REST_STOP_COUNT>5</REST_STOP_COUNT><ROUTEID>165000004</ROUTEID></itemList>
<itemList><ARRIVALESTIMATETIME>60</ARRIVALESTIMATETIME><BSTOPID>165000111</BSTOPID><BUSID>7231213</BUSID><CONGESTION>255</CONGESTION><LASTBUSYN>1</LASTBUSYN><LOW_TP_CD>1</LOW_TP_CD><REMAIND_SEAT>14</REMAIND_SEAT><REST_STOP_COUNT>1</REST_STOP_COUNT><ROUTEID>165000004</ROUTEID></itemList></msgBody></ServiceResult>`;

describe('normalizeGyeonggi', () => {
  it('reads seconds, minutes when seconds are missing, and low floor; gives no Seoul vehicle id', () => {
    const [r] = normalizeGyeonggi(gyeonggi([city])).routes;
    expect(r).toMatchObject({ routeId: '200000185', routeName: '13-4', kind: null });
    expect(r!.vehicles.map((v) => [v.seconds, v.message, v.lowFloor])).toEqual([[170, '2번째 전', true], [720, '8번째 전', undefined]]);
    expect(r!.vehicles.some((v) => 'vehId' in v)).toBe(false);
  });
  it('takes crowding and seats only from the route types that report them', () => {
    const [a, b] = normalizeGyeonggi(gyeonggi([city, express])).routes;
    expect([a!.vehicles[0]!.crowd, a!.vehicles[0]!.seats]).toEqual([3, null]);
    expect([b!.vehicles[0]!.crowd, b!.vehicles[0]!.seats, b!.kind, b!.routeName, b!.vehicles.length]).toEqual([null, 21, '광역', '7770', 1]);
  });
  it('accepts a single row, "no result", ended service and errors', () => {
    expect(normalizeGyeonggi(gyeonggi(city)).routes).toHaveLength(1);
    expect(normalizeGyeonggi(gyeonggi(undefined, 4))).toEqual({ routes: [] });
    expect(normalizeGyeonggi(gyeonggi(undefined, 22)).error).toMatch(/^22/);
    const ended = { routeId: 1, routeName: '1', flag: 'STOP', plateNo1: '', predictTime1: '', plateNo2: '', predictTime2: '' };
    expect(normalizeGyeonggi(gyeonggi([ended])).routes[0]!.vehicles.map((v) => v.message)).toEqual(['운행종료']);
  });
});

describe('normalizeIncheon', () => {
  it('groups buses by route under the route search\'s ids, without 255 values', () => {
    const { routes } = normalizeIncheon(incheon);
    expect(routes.map((r) => r.routeId)).toEqual(['365000004']);
    expect(routes[0]!.vehicles).toEqual([
      { seconds: 491, message: '5번째 전', crowd: 1, seats: null, full: false, last: false },
      { seconds: 60, message: '1번째 전', crowd: null, seats: 14, full: false, last: true, lowFloor: true },
    ]);
  });
  it('takes the route number from the leg and orders the buses', () => {
    const leg = { mode: 'BUS', busStop: { regionId: '365000111', routeIds: ['365000004'], routeNames: ['4'], lanes: [{ id: '365000004', name: '4', kind: '간선' }] } } as unknown as TransitLeg;
    const s = busSnapshot(leg, { observedAt: 0, routes: normalizeIncheon(incheon).routes })!;
    expect(s.vehicles.map((v) => [v.arrivalAt, v.route, v.kind])).toEqual([[60_000, '4', '간선'], [491_000, '4', '간선']]);
  });
  it('tells an empty answer from a refusal', () => {
    expect(normalizeIncheon('<ServiceResult><msgHeader><resultCode>0</resultCode></msgHeader><msgBody/></ServiceResult>')).toEqual({ routes: [] });
    expect(normalizeIncheon('<r><returnAuthMsg>SERVICE_ACCESS_DENIED_ERROR</returnAuthMsg></r>').error).toBe('SERVICE_ACCESS_DENIED_ERROR');
    expect(normalizeIncheon('Forbidden').error).toBeTruthy();
  });
});

describe('/api/arrivals/bus?stationId=', () => {
  const ask = (id: string, body: string) => {
    const urls: string[] = [];
    const upstream = (async (u: string) => (urls.push(u), new Response(body))) as unknown as typeof fetch;
    return handleBusArrivals(new Request(`https://t.app/api/arrivals/bus?stationId=${id}`, { headers: { 'sec-fetch-site': 'same-origin' } }), { DATA_GO_KR_API_KEY: 'a+b==' }, upstream).then(async (r) => ({ status: r.status, text: await r.text(), urls }));
  };
  it('asks each region its own service and hides the key', async () => {
    const g = await ask('202000208', JSON.stringify({ ...gyeonggi([city]), echo: 'a+b==' }));
    expect(g.urls).toEqual(['https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2?serviceKey=a%2Bb%3D%3D&stationId=202000208&format=json']);
    expect(g.text).not.toContain('a+b==');
    const i = await ask('365000111', incheon);
    expect(i.urls[0]).toContain('6280000/busArrivalService/getAllRouteBusArrivalList?serviceKey=a%2Bb%3D%3D&bstopId=165000111&');
    expect(JSON.parse(i.text).routes).toHaveLength(1);
  });
  it('reports a refused service and rejects other ids', async () => {
    expect(JSON.parse((await ask('202000208', 'Forbidden')).text).upstreamError).toContain('Forbidden');
    for (const bad of ['101000002', '2020', '202000208&x=1'.slice(0, 5), 'abc']) expect((await ask(bad, '')).status).toBe(400);
  });
});
