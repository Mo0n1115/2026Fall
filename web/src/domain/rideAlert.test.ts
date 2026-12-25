import { describe, expect, it } from 'vitest';
import { afterRide, busMessage, alertSupport, alightRide, boardRide, isTimed, nearStop, secondsLeft, timedLead, timedRide } from './rideAlert';
import type { ArrivalSnapshot, Route, TransitLeg, Vehicle } from './types';

const browser = { userAgent: '', touchPoints: 5, standalone: false, push: true, permission: 'default' as const };
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
};

describe('alertSupport', () => {
  it('is ready on Android and on computers', () => {
    for (const userAgent of [UA.android, UA.samsung, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140 Safari/537.36 Edg/140', 'Mozilla/5.0 (Windows NT 10.0; rv:140.0) Firefox/140.0']) expect(alertSupport({ ...browser, userAgent })).toBe('ready');
    expect(alertSupport({ ...browser, userAgent: UA.ipad, touchPoints: 0 })).toBe('ready'); // a Mac
  });
  it('sends iPhone and iPad to the home screen first', () => {
    expect(alertSupport({ ...browser, userAgent: UA.iphone, push: false })).toBe('add-to-home');
    expect(alertSupport({ ...browser, userAgent: UA.ipad })).toBe('add-to-home');
    expect(alertSupport({ ...browser, userAgent: UA.iphone, standalone: true })).toBe('ready');
    expect(alertSupport({ ...browser, userAgent: UA.iphone, standalone: true, push: false })).toBe('old-ios');
  });
  it('names the browsers inside other apps', () => {
    for (const app of ['KAKAOTALK/25.1.0', 'NAVER(inapp; search; 2000; 12.9.1)', 'Instagram 300.0', 'Line/14.0.0']) expect(alertSupport({ ...browser, userAgent: `${UA.iphone} ${app}` })).toBe('in-app');
    expect(alertSupport({ ...browser, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) Chrome/140' })).toBe('in-app');
  });
  it('tells a refusal from a browser without push', () => {
    expect(alertSupport({ ...browser, userAgent: UA.android, permission: 'denied' })).toBe('denied');
    expect(alertSupport({ ...browser, userAgent: UA.android, push: false })).toBe('none');
  });
});

const subway = { mode: 'SUBWAY', line: '4호선', duration: 600, from: { name: '서울역', position: [37.5547, 126.9707] }, to: { name: '동대문역사문화공원역' }, stopNames: ['서울역', '회현', '명동', '충무로', '동대문역사문화공원'] } as unknown as TransitLeg;
const bus = { mode: 'BUS', line: '301', duration: 600, from: { name: '남대문', position: [37.55, 126.97] }, to: { name: '잠실역' }, busStop: { arsId: '02145', routeIds: [], routeNames: [] }, alightArsId: '24123' } as unknown as TransitLeg;

describe('alightRide', () => {
  it('sends the two stations before, nearest first', () => {
    expect(alightRide(subway, '4123')).toMatchObject({ goal: 'ALIGHT', place: '4호선', before: ['충무로', '명동'] });
    expect(alightRide({ ...subway, stopNames: ['a', 'b'] }, '1')!.before).toEqual(['a']);
  });
  it('has nothing to offer where the ride cannot be followed', () => {
    expect(alightRide({ ...subway, stopNames: undefined }, '1')).toBeNull();
    expect(alightRide(bus, '111')).toMatchObject({ kind: 'BUS', place: '24123' });
    expect(alightRide({ ...bus, alightArsId: undefined }, '111')).toBeNull();
  });
  it('names the route of the bus, by itself only when there is one', () => {
    const at = (routeIds: string[], route?: string) => alightRide({ ...bus, busStop: { ...bus.busStop!, routeIds } }, '111', undefined, route)!.before;
    expect([at(['100100020']), at(['100100020', '100100021']), at(['100100020', '100100021'], '100100021')]).toEqual([['100100020'], [], ['100100021']]);
  });
  it('counts the time left by the stations still to go', () => expect([secondsLeft(subway, null), secondsLeft(subway, 3)]).toEqual([600, 150]));
  it('counts it by the stops of a bus, which has no list of names', () => {
    const stop = { name: 's', position: [37.5, 127] as [number, number] };
    expect(secondsLeft({ ...subway, mode: 'BUS', stopNames: undefined, stopList: Array(5).fill(stop) }, 3)).toBe(150);
  });
});

it('says when to get off a bus by the stops left', () => {
  expect([3, 2, 1, 0].map((n) => busMessage('안암역', n, '목적지까지 걸으세요 · 약 3분'))).toEqual([
    null, null,
    { title: '1정거장 뒤 하차하세요', body: '안암역에서 내리세요' },
    { title: '지금 내리세요', body: '안암역에 도착합니다. 목적지까지 걸으세요 · 약 3분' },
  ]);
  expect(busMessage('안암역', 0, '')!.body).toBe('안암역에 도착합니다');
});

describe('afterRide', () => {
  const walk = (to: object, duration = 180) => ({ mode: 'WALK', duration, to });
  const home = { name: '우리 집' };
  const after = (legs: object[], vias?: object[]) => afterRide({ legs, vias } as unknown as Route, 0);
  it('says where to walk without naming a searched place', () => {
    expect(after([{ ...subway, exit: '8' }, walk(home)])).toEqual({ after: '8번 출구로 나가 목적지까지 걸으세요 · 약 3분', walk: 180 });
    expect(after([subway, walk(home), subway], [home])).toEqual({ after: '경유지까지 걸으세요 · 약 3분', walk: null });
  });
  it('leads to the next line or stop when changing', () => {
    expect(after([bus, walk({}, 60), subway])).toEqual({ after: '4호선 타는 곳까지 걸으세요 · 약 1분', walk: null });
    expect(after([subway, walk({}), bus]).after).toBe('남대문 정류장까지 걸으세요 · 약 3분');
    expect(after([subway]).after).toBe('');
  });
});

describe('boardRide', () => {
  const seen = (...vehicles: Partial<Vehicle>[]) => ({ source: 'realtime', observedAt: 0, validForMs: 1, vehicles }) as ArrivalSnapshot;
  const soon = { trainNo: '1', arrivalAt: 60_000, terminal: '오이도' }, later = { trainNo: '2', arrivalAt: 400_000, terminal: '사당행' };
  it('waits for the first one that is not already here', () => {
    expect(boardRide(subway, seen(soon, later), null, 0)).toMatchObject({ goal: 'BOARD', place: '서울역', vehicle: '2', label: '4호선 사당행 열차' });
  });
  it('stays with the one it waits for until that is gone', () => {
    expect(boardRide(subway, seen({ ...later, arrivalAt: 60_000 }, { trainNo: '3', arrivalAt: 900_000 }), '2', 0)!.vehicle).toBe('2');
    expect(boardRide(subway, seen({ trainNo: '3', arrivalAt: 900_000 }), '2', 0)!.vehicle).toBe('3');
  });
  it('skips a train that ends before the rider gets off, and buses without an id', () => {
    expect(boardRide(subway, seen({ trainNo: '5', arrivalAt: 400_000, terminal: '명동' }), null, 0)).toBeNull();
    expect(boardRide(bus, seen({ arrivalAt: 400_000 }), null, 0)).toBeNull();
    expect(boardRide(bus, seen({ vehId: '111', arrivalAt: 400_000, route: '301' }), null, 0)!.label).toBe('301번 버스');
    expect(boardRide(subway, { ...seen(later), source: 'demo' }, null, 0)).toBeNull();
  });
});

it('nearStop needs a good position within 200 m', () => {
  const at = (lat: number, accuracy = 20) => nearStop(bus, { position: [lat, 126.97], accuracy });
  expect([at(37.5515), at(37.553), at(37.55, 500), nearStop(bus, null)]).toEqual([true, false, false, false]);
});

it('a timed ride names no vehicle and comes a stop and a bit ahead', () => {
  const leg = { ...bus, duration: 1200, stopList: Array.from({ length: 11 }, () => ({ name: '', position: [0, 0] })) } as unknown as TransitLeg;
  expect(timedRide(leg, 60)).toMatchObject({ goal: 'ALIGHT', kind: 'WALK', place: '', vehicle: '', walk: 60 });
  expect([isTimed(timedRide(leg, null)), isTimed(null), timedLead(leg)]).toEqual([true, false, 150]);
});
