import { describe, expect, it } from 'vitest';
import { handleBusArrivals, normalizeBus } from './busArrivals';
import { sampleBus } from './fixtures';

describe('normalizeBus', () => {
  const { routes } = normalizeBus(sampleBus);
  it('maps routes, countdowns, crowding and seats', () => {
    expect(routes.map((r) => r.routeName)).toEqual(['2412', '341', 'M4101']);
    expect(routes[0]!.vehicles[0]).toEqual({ vehId: '111049154', seconds: 151, message: '2분31초후[2번째 전]', crowd: 1, seats: null, full: false, last: false });
    expect(routes[0]!.vehicles[1]!.crowd).toBe(3);
    expect(routes[2]!.vehicles[0]).toMatchObject({ seconds: 300, seats: 12, crowd: null });
  });
  it('keeps message-only buses and drops empty slots', () => {
    expect(routes[1]!.vehicles).toHaveLength(2);
    expect(routes[1]!.vehicles[0]).toMatchObject({ seconds: null, message: '곧 도착', crowd: 2 });
    expect(routes[1]!.vehicles[1]).toMatchObject({ seconds: null, message: '운행종료' });
  });
  it('accepts a single item object and reports header errors', () => {
    expect(normalizeBus({ msgHeader: { headerCd: '0' }, msgBody: { itemList: { busRouteAbrv: '7211', arrmsg1: '곧 도착' } } }).routes).toHaveLength(1);
    expect(normalizeBus({ msgHeader: { headerCd: '3', headerMsg: '정류소를 찾을 수 없습니다' }, msgBody: { itemList: null } }).error).toMatch(/^3 /);
  });
});

describe('handleBusArrivals', () => {
  const same = { 'sec-fetch-site': 'same-origin' };
  it('calls the documented endpoint with the encoded key and hides it', async () => {
    let called = '';
    const upstream = (async (url: string) => ((called = url), new Response(JSON.stringify({ ...sampleBus, echo: 'a+b/c==' })))) as unknown as typeof fetch;
    const r = await handleBusArrivals(new Request('https://t.netlify.app/api/arrivals/bus?arsId=02-145', { headers: same }), { DATA_GO_KR_API_KEY: 'a+b/c==' }, upstream);
    expect(called).toBe('http://ws.bus.go.kr/api/rest/stationinfo/getStationByUid?serviceKey=a%2Bb%2Fc%3D%3D&arsId=02145&resultType=json');
    const text = await r.text();
    expect(text).not.toContain('a+b/c==');
    expect(JSON.parse(text).routes).toHaveLength(3);
  });
  it('reports gateway XML errors and validates input', async () => {
    const xml = (async () => new Response('<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>')) as unknown as typeof fetch;
    const r = await handleBusArrivals(new Request('https://t.netlify.app/api/arrivals/bus?arsId=02145', { headers: same }), { DATA_GO_KR_API_KEY: 'k' }, xml);
    expect(((await r.json()) as { upstreamError: string }).upstreamError).toBe('SERVICE_KEY_IS_NOT_REGISTERED_ERROR');
    expect((await handleBusArrivals(new Request('https://t.netlify.app/api/arrivals/bus?arsId=12', { headers: same }), { DATA_GO_KR_API_KEY: 'k' })).status).toBe(400);
  });
});

describe('route kind and low floor', () => {
  it('reads routeType and busType, and says nothing for other values', () => {
    const [a, b] = normalizeBus({ msgBody: { itemList: [{ routeType: '3', arrmsg1: '1분', busType1: '1', arrmsg2: '5분', busType2: '0' }, { routeType: '0' }] } }).routes;
    expect([a!.kind, b!.kind]).toEqual(['간선', null]);
    expect(a!.vehicles.map((v) => v.lowFloor)).toEqual([true, undefined]);
  });
});
