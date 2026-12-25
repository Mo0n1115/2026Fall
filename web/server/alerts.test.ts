import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto';
import ece from 'http_ece';
import { describe, expect, it } from 'vitest';
import { decide, handleAlerts, handleTick, nextLook, readAddress, seeArrival, seeBus, seeOnRoute, seeTrain, type Seen } from './alerts';
import type { BusRouteArrival } from './busArrivals';
import type { SubwayTrain } from './subwayArrivals';
import type { TrainPosition } from './subwayPosition';
import { pushKeys } from './webPush';

const NOW = Date.parse('2026-12-25T03:00:00Z');
const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret', SEOUL_SUBWAY_API_KEY: 'k1', DATA_GO_KR_API_KEY: 'k2' };
const phone = createECDH('prime256v1');
const p256dh = phone.generateKeys('base64url'), auth = randomBytes(16).toString('base64url');
const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
const subscription = { endpoint, keys: { p256dh, auth } };

const at = (station: string, status: string, receivedAt: number | null = NOW) => [{ trainNo: '4123', station, status, receivedAt }] as TrainPosition[];
const off = { vehicle: '4123', stop: '동대문역사문화공원역', before: ['충무로', '명동'] };

describe('seeTrain', () => {
  const see = (station: string, status: string, received: number | null = NOW) => seeTrain(off, at(station, status, received), NOW).at;
  it('is said from the station before on, not only after leaving it', () => {
    expect([see('충무로', '0'), see('충무로', '1'), see('충무로', '2'), see('동대문역사문화공원', '3')]).toEqual(['ready', 'ready', 'ready', 'ready']);
  });
  it('is not said two stations ahead', () => {
    expect([see('명동', '2'), see('충무로', '3'), see('회현(남대문시장)', '1')]).toEqual(['near', 'near', 'far']);
  });
  it('knows the last station itself, and one that is behind', () => {
    expect([see('동대문역사문화공원(DDP)', '0'), see('동대문역사문화공원', '2')]).toEqual(['now', 'gone']);
  });
  it('does not trust a missing train or an old report', () => {
    expect([see('충무로', '1', NOW - 200_000), seeTrain(off, [], NOW).at]).toEqual(['miss', 'miss']);
  });
});

describe('seeArrival', () => {
  const see = (t: Partial<SubwayTrain>) => seeArrival({ vehicle: '4123' }, [{ trainNo: '4123', code: '99', seconds: null, message: '', receivedAt: NOW, ...t } as SubwayTrain], NOW);
  it('is said when the train is at the station before', () => {
    expect(['3', '4', '5'].map((code) => see({ code }).at)).toEqual(['ready', 'ready', 'ready']);
    expect(see({ seconds: 110 }).at).toBe('ready');
  });
  it('waits for one further away', () => {
    expect(see({ seconds: 400 })).toEqual({ at: 'far', dueAt: NOW + 400_000 });
    expect(see({ message: '[3]번째 전역 (강남)' }).at).toBe('near');
    expect(see({ message: '[7]번째 전역 (강남)' }).at).toBe('far');
    expect([see({ code: '0' }).at, see({ code: '2' }).at]).toEqual(['now', 'gone']);
  });
});

describe('seeBus', () => {
  const due = NOW + 600_000;
  const see = (message: string, seconds: number | null, goal: 'BOARD' | 'ALIGHT' = 'ALIGHT') =>
    seeBus({ goal, vehicle: '111', told: false }, [{ vehicles: [{ vehId: '9', message: '곧 도착', seconds: 5 }, { vehId: '111', message, seconds }] } as BusRouteArrival], NOW, due);
  it('reads how far the bus is', () => {
    expect([see('곧 도착', null), see('3분후[1번째 전]', 180), see('1분50초후[2번째 전]', 110), see('5분후[3번째 전]', 300)].map((s) => s.at)).toEqual(['ready', 'ready', 'near', 'near']); // by the stops, not the time
    expect(see('곧 도착', null, 'BOARD').at).toBe('now');
    expect(seeBus({ goal: 'ALIGHT', vehicle: '111', told: true }, [{ vehicles: [{ vehId: '111', message: '곧 도착', seconds: 20 }] } as BusRouteArrival], NOW, due).at).toBe('now');
    expect(see('12분후[9번째 전]', 720)).toEqual({ at: 'far', dueAt: NOW + 720_000 });
  });
  it('takes a bus that is not listed yet as far from where to get off, but as gone from where to get on', () => {
    const none = (goal: 'BOARD' | 'ALIGHT', now = NOW, told = false) => seeBus({ goal, vehicle: '5', told }, [], now, due).at;
    expect([none('ALIGHT'), none('ALIGHT', due + 301_000), none('BOARD'), none('ALIGHT', NOW, true)]).toEqual(['far', 'miss', 'miss', 'gone']);
  });
});

describe('seeOnRoute', () => {
  const see = (order: number, stopped = false) => seeOnRoute({ order, stopped }, 15, NOW)?.at;
  it('counts the stops of the route still to come', () => {
    expect([see(5), see(11), see(12), see(13), see(14), see(15, true)]).toEqual(['far', 'near', 'near', 'ready', 'ready', 'now']);
  });
  it('knows when the stop is behind', () => expect([see(15), see(16, true), see(20)]).toEqual(['gone', 'gone', 'gone']));
  it('does not take the end of the last round for a stop that is behind', () => expect([see(22), see(90)]).toEqual([undefined, undefined]));
});

describe('decide', () => {
  const row = { goal: 'ALIGHT', kind: 'SUBWAY', stop: '강남역', label: '', after: '3번 출구로 나가 목적지까지 걸으세요 · 약 4분', walk: 240, misses: 0, lost: false, told: false, near: 0 } as const;
  const say = (seen: Seen, r: object = {}) => decide({ ...row, ...r }, seen, NOW + 600_000, NOW);
  it('says it once, one stop ahead, and is done', () => {
    expect(say({ at: 'ready' })).toEqual({ say: { title: '1개 역 뒤 하차하세요', body: '강남역에서 내리세요' }, keep: { told: true, near: 1, misses: 0, check_at: NOW + 25_000 } });
    expect(say({ at: 'ready' }, { told: true }).say).toBeUndefined();
    expect([1, 2].map((left) => say({ at: 'ready', left }, { kind: 'BUS' }).say?.title)).toEqual(['1정거장 뒤 하차하세요', '2정거장 뒤 하차하세요']);
    expect(say({ at: 'ready' }, { kind: 'BUS', stop: '수유시장' }).say).toEqual({ title: '곧 하차하세요', body: '1~2정거장 뒤 수유시장 정류장에서 내리세요' });
    expect(say({ at: 'ready' }, { goal: 'BOARD', kind: 'BUS', label: '301번 버스' }).say?.title).toBe('곧 버스가 도착합니다');
    expect(say({ at: 'ready' }, { goal: 'BOARD', label: '2호선 성수행 열차' })).toEqual({ say: { title: '곧 지하철이 도착합니다', body: '2호선 성수행 열차 · 강남역에서 탈 준비를 해 주세요' } });
  });
  it('then says where to walk, and when that walk should be over', () => {
    const now = say({ at: 'now' }, { told: true });
    expect(now.say).toEqual({ title: '지금 내리세요', body: '강남역에 도착합니다. 3번 출구로 나가 목적지까지 걸으세요 · 약 4분' });
    expect(now.keep).toEqual({ goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '', check_at: NOW + 300_000, expires_at: NOW + 240_000 + 1_800_000 });
    const gone = { say: { title: '이제 걸으세요', body: row.after }, keep: { goal: 'ARRIVE', check_at: NOW + 240_000 } };
    expect(say({ at: 'gone' }, { told: true })).toMatchObject(gone);
    expect(say({ at: 'miss' }, { told: true, misses: 2 })).toMatchObject(gone);
    expect(say({ at: 'gone' }, { told: true, walk: null }).keep).toBeUndefined(); // a change of lines: the next boarding is sent by the phone
    expect(say({ at: 'now' }, { goal: 'ARRIVE', kind: 'WALK' })).toEqual({ say: { title: '도착할 시간입니다', body: '목적지에 도착했다면 틈에서 안내를 마쳐 주세요' } });
  });
  it('never goes silent about a lost vehicle, and says so once', () => {
    expect(say({ at: 'miss' }).say).toBeUndefined();
    const third = say({ at: 'miss' }, { misses: 2 });
    expect(third.say?.title).toBe('차량 위치를 확인하지 못했습니다');
    expect(third.keep?.lost).toBe(true);
    expect(say({ at: 'miss' }, { misses: 5, lost: true })).toMatchObject({ say: undefined, keep: { misses: 6 } });
    expect(say({ at: 'miss' }, { misses: 19, lost: true }).keep).toBeUndefined();
    expect(say({ at: 'miss' }, { misses: 2, goal: 'BOARD' }).keep).toBeUndefined();
  });
  it('notices that a train went past while it could not be seen', () => {
    let r: object = { misses: 0, lost: false, near: 0 };
    const said: (string | undefined)[] = [];
    for (const seen of ['near', 'miss', 'miss', ...Array(9).fill('far')] as ('near' | 'miss' | 'far')[]) {
      const out = say({ at: seen }, r);
      said.push(out.say?.title);
      if (!out.keep) break;
      expect(out.keep.check_at).toBe(NOW + 25_000);
      r = out.keep;
    }
    expect(said).toHaveLength(12);
    expect(said.filter(Boolean)).toEqual(['내릴 곳을 지났을 수 있습니다']);
    expect(say({ at: 'ready' }, { near: 5 }).say?.title).toBe('1개 역 뒤 하차하세요'); // an express train between its stops
  });
  it('looks again at half the remaining time, never later than a few minutes', () => {
    expect(say({ at: 'far' }).keep?.check_at).toBe(NOW + 300_000);
    expect([nextLook('SUBWAY', NOW + 3600_000, NOW), nextLook('BUS', NOW + 3600_000, NOW), nextLook('BUS', NOW + 20_000, NOW), nextLook('BUS', NOW - 1, NOW)].map((t) => t - NOW)).toEqual([300_000, 150_000, 25_000, 60_000]);
  });
});

it('goes by the expected time when the vehicle is not known, and says that it does', () => {
  const row = { goal: 'ALIGHT', kind: 'WALK', stop: '안암역', label: '', after: '', walk: 240, misses: 0, lost: false, told: false, near: 0 } as const;
  const out = decide(row, { at: 'now' }, NOW, NOW);
  expect(out.say).toEqual({ title: '곧 하차할 시간입니다', body: '예상 시간 기준입니다. 안암역에 가까워졌는지 확인해 주세요.' });
  expect(out.keep).toMatchObject({ goal: 'ARRIVE', check_at: NOW + 240_000 + 180_000 });
  expect(decide({ ...row, walk: null }, { at: 'now' }, NOW, NOW).keep).toBeUndefined();
});

describe('a whole ride', () => {
  // A 20 minute ride that runs five minutes early, looked at only when due, in 30 second rounds.
  it.each([1200, 900, 1500])('is announced one stop ahead when it takes %i s', (real) => {
    const stations = ['서울', '회현', '명동', '충무로', '동대문역사문화공원'];
    let check = nextLook('SUBWAY', NOW + 1200_000, NOW), looks = 0;
    for (let now = NOW; now < NOW + 3600_000; now += 30_000) {
      if (check > now) continue;
      looks++;
      const p = Math.min(3.99, ((now - NOW) / 1000 / real) * 4);
      const i = Math.floor(p);
      const out = decide({ goal: 'ALIGHT', kind: 'SUBWAY', stop: '동대문역사문화공원역', label: '', after: '', walk: null, misses: 0, lost: false, told: false, near: 0 }, seeTrain(off, at(stations[i]!, p - i < 0.2 ? '1' : '2', now), now), NOW + 1200_000, now);
      if (out.say) {
        expect(out.say.title).toBe('1개 역 뒤 하차하세요');
        expect(i).toBe(3);
        expect(looks).toBeLessThan(25);
        return;
      }
      check = out.keep!.check_at;
    }
    throw new Error('never said');
  });
});

describe('readAddress', () => {
  it('accepts the push services of every browser', () => {
    for (const host of ['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com']) expect(readAddress({ ...subscription, endpoint: `https://${host}/x` })).not.toBeNull();
  });
  it('calls nothing else', () => {
    for (const e of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com', 'https://169.254.169.254/', 'https://fcm.googleapis.com:8443/x', 'https://evilnotify.windows.com.x/', 'https://a@web.push.apple.com/', 5])
      expect(readAddress({ ...subscription, endpoint: e })).toBeNull();
    expect(readAddress({ endpoint, keys: { p256dh: 'x', auth } })).toBeNull();
  });
});

type Call = { url: string; method: string; body: unknown; headers: Record<string, string> };
const world = (answer: (c: Call) => Response | undefined) => {
  const calls: Call[] = [];
  const f = (async (u: string | URL, init: RequestInit = {}) => {
    const text = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const c = { url: decodeURIComponent(String(u)), method: init.method ?? 'GET', body: text, headers: init.headers as Record<string, string> };
    calls.push(c);
    return answer(c) ?? (c.url.includes('use_alert_call') ? Response.json(true) : new Response(null, { status: 204 }));
  }) as unknown as typeof fetch;
  return { calls, f };
};
const ask = (method: string, body?: object, site = 'same-origin') => new Request('https://x.test/api/alerts', { method, headers: { 'sec-fetch-site': site }, ...(body ? { body: JSON.stringify(body) } : {}) });
const ride = { goal: 'ALIGHT', kind: 'SUBWAY', place: '4호선', vehicle: '4123', stop: '충무로역', label: '', before: ['명동', '회현'], seconds: 600 };

describe('handleAlerts', () => {
  it('derives one valid key pair from the server secret', async () => {
    const res = await handleAlerts(ask('GET'), env);
    const { key } = (await res.json()) as { key: string };
    expect(key).toBe(pushKeys('secret').publicKey);
    expect(Buffer.from(key, 'base64url')).toHaveLength(65);
    expect(pushKeys('other').publicKey).not.toBe(key);
    expect(JSON.stringify({ key })).not.toContain(pushKeys('secret').privateKey);
  });
  it('sends the hello encrypted, signed for that service, short-lived and urgent', async () => {
    const { calls, f } = world((c) => (c.url === endpoint ? new Response(null, { status: 201 }) : undefined));
    expect((await handleAlerts(ask('POST', { subscription, test: true }), env, f, NOW)).status).toBe(200);
    expect(calls).toHaveLength(1);
    const h = calls[0]!.headers;
    expect(h).toMatchObject({ TTL: '120', Urgency: 'high', 'Content-Encoding': 'aes128gcm' });
    const [, jwt, k] = h.Authorization!.match(/^vapid t=([^,]+), ?k=(.+)$/)!;
    const [head, claims, sig] = jwt!.split('.');
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://teum.m0on1115.com' });
    const raw = Buffer.from(k!, 'base64url');
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig!, 'base64url'))).toBe(true);
    // Read back by another implementation, with the phone's keys.
    const plain = ece.decrypt(Buffer.from(calls[0]!.body as Uint8Array), { version: 'aes128gcm', privateKey: phone, authSecret: auth });
    expect(JSON.parse(plain.toString()).title).toBe('길 안내 알림을 켰습니다');
  });
  it('keeps a ride, and forgets it', async () => {
    const { calls, f } = world((c) => (c.url.includes('save_ride_alert') ? Response.json(true) : undefined));
    expect((await handleAlerts(ask('POST', { subscription, ride }), env, f, NOW)).status).toBe(200);
    const p = (calls[0]!.body as { p: Record<string, unknown> }).p;
    expect(p).toMatchObject({ goal: 'ALIGHT', place: '4호선', due_at: new Date(NOW + 600_000).toISOString(), check_at: new Date(NOW).toISOString() }); // at once: the time may be a guess
    expect(p).not.toHaveProperty('seconds');
    await handleAlerts(ask('DELETE', { subscription }), env, f, NOW);
    expect(calls[1]).toMatchObject({ method: 'DELETE', url: `https://abc.supabase.co/rest/v1/ride_alerts?id=eq.${p.id}` });
  });
  it('looks at a timed ride just when it is due', async () => {
    const { calls, f } = world((c) => (c.url.includes('save_ride_alert') ? Response.json(true) : undefined));
    const timed = { goal: 'ALIGHT', kind: 'WALK', place: '', vehicle: '', stop: '안암역', label: '', after: '', walk: null, before: [], seconds: 600 };
    expect((await handleAlerts(ask('POST', { subscription, ride: timed }), env, f, NOW)).status).toBe(200);
    expect((calls[0]!.body as { p: object }).p).toMatchObject({ goal: 'ALIGHT', kind: 'WALK', stop: '안암역', check_at: new Date(NOW + 600_000).toISOString() });
  });
  it('refuses what it cannot follow', async () => {
    const { calls, f } = world(() => undefined);
    const bad = [{ ...ride, before: [] }, { ...ride, place: '4호선/..' }, { ...ride, seconds: 1e9 }, { ...ride, goal: 'X' }, { ...ride, goal: 'BOARD' }, { ...ride, kind: 'BUS' }, { ...ride, kind: 'BUS', place: '09005', vehicle: '109042031', before: ['명동'] }, null];
    for (const r of bad) expect((await handleAlerts(ask('POST', { subscription, ride: r }), env, f, NOW)).status).toBe(400);
    expect((await handleAlerts(ask('POST', { ride }), env, f, NOW)).status).toBe(400);
    expect((await handleAlerts(ask('POST', { subscription, ride }, 'cross-site'), env, f, NOW)).status).toBe(403);
    expect((await handleAlerts(ask('GET'), {}, f, NOW)).status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

it('waits for the walking time on foot', async () => {
  const { calls, f } = world((c) => (c.url.includes('save_ride_alert') ? Response.json(true) : undefined));
  expect((await handleAlerts(ask('POST', { subscription, ride: { goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '', stop: '목적지', label: '', after: '', walk: null, before: [], seconds: 180 } }), env, f, NOW)).status).toBe(200);
  expect((calls[0]!.body as { p: object }).p).toMatchObject({ goal: 'ARRIVE', check_at: new Date(NOW + 180_000).toISOString() });
});

describe('handleTick', () => {
  const row = (id: string, more: object = {}) => ({ id, endpoint, p256dh, auth, goal: 'ALIGHT', kind: 'SUBWAY', place: '4호선', vehicle: '4123', stop: '충무로역', label: '', before: ['명동', '회현'], due_at: new Date(NOW + 600_000).toISOString(), after: '', walk: null, misses: 0, lost: false, told: false, near: 0, ...more });
  const tick = (rows: object[], source: object, pushed = 201, allowed = true) => {
    const w = world((c) =>
      c.url.includes('claim_ride_alerts') ? Response.json(rows)
      : c.url.includes('use_alert_call') ? Response.json(allowed)
      : c.url.includes('swopenAPI') || c.url.includes('ws.bus') ? Response.json(source)
      : c.url === endpoint ? new Response(null, { status: pushed })
      : undefined);
    return handleTick(new Request('https://x.test/api/alerts/tick', { method: 'POST' }), env, w.f, () => NOW).then(() => w.calls);
  };
  const train = (statnNm: string, trainSttus = '1') => ({ realtimePositionList: [{ subwayNm: '4호선', trainNo: '4123', statnNm, trainSttus, recptnDt: '2026-12-25 12:00:00' }] });
  const of = (calls: Call[], part: string) => calls.filter((c) => c.url.includes(part));

  it('asks once for everyone on a line, and tells those who are due', async () => {
    const calls = await tick([row('a'), row('b'), row('c', { stop: '사당역', before: ['총신대입구', '동작'] })], train('명동'));
    expect(of(calls, 'realtimePosition')).toHaveLength(1);
    expect(of(calls, endpoint)).toHaveLength(2);
    const kept = calls.filter((c) => c.method === 'PATCH').map((c) => (c.body as { told?: boolean }).told);
    expect([kept.filter(Boolean).length, kept.length]).toEqual([2, 3]);
  });
  it('asks the station, not the line, about a train to get on', async () => {
    const calls = await tick([row('a', { goal: 'BOARD', place: '천호역', label: '4호선 열차', before: [] })], { realtimeArrivalList: [{ btrainNo: '4123', arvlCd: '5', recptnDt: '2026-12-25 12:00:00' }] });
    expect(of(calls, 'realtimeStationArrival')[0]!.url).toContain('천호(풍납토성)');
    expect(of(calls, endpoint)).toHaveLength(1);
  });
  it('says it again when the message was not taken, and forgets a browser that is gone', async () => {
    expect((await tick([row('a')], train('명동'), 500)).at(-1)).toMatchObject({ method: 'PATCH', body: { check_at: new Date(NOW + 25_000).toISOString() } });
    expect((await tick([row('a')], train('명동'), 410)).at(-1)!.method).toBe('DELETE');
  });
  it('asks nothing beyond its share of the daily limit, and warns the rider instead', async () => {
    const calls = await tick([row('a', { misses: 2 })], train('명동'), 201, false);
    expect(of(calls, 'swopenAPI')).toHaveLength(0);
    expect(of(calls, endpoint)).toHaveLength(1);
  });
  it('turns into the walk to the destination, which asks no source', async () => {
    const off = await tick([row('a', { told: true, after: '목적지까지 걸으세요 · 약 2분', walk: 120 })], train('충무로'));
    expect(off.at(-1)).toMatchObject({ method: 'PATCH', body: { goal: 'ARRIVE', kind: 'WALK', vehicle: '', check_at: new Date(NOW + 180_000).toISOString(), expires_at: new Date(NOW + 1_920_000).toISOString() } });
    const there = await tick([row('a', { goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '' })], {});
    expect(there.map((c) => c.method)).toEqual(['POST', 'POST', 'DELETE']);
    expect(there[1]!.url).toBe(endpoint);
  });
  describe('a bus that its stop does not list', () => {
    const bus = (more: object = {}) => row('a', { kind: 'BUS', place: '09005', vehicle: '109042031', stop: '수유시장', before: ['100100021'], ...more });
    const stop = { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ busRouteId: '100100020', staOrd: '40' }, { busRouteId: '100100021', staOrd: '15', arrmsg1: '14분후[7번째 전]', traTime1: '840', vehId1: '109042251' }] } };
    const run = (stOrd: string, more: object = {}, dataTm = '20261225115950', cutOff = false) => {
      const w = world((c) =>
        c.url.includes('claim_ride_alerts') ? Response.json([bus(more)])
        : cutOff && c.url.includes('ws.bus.go.kr') ? new Response(new ReadableStream({ start: (s) => s.error(new TypeError('fetch failed')) }))
        : c.url.includes('getStationByUid') || c.url.includes('op=station') ? Response.json(stop)
        : c.url.includes('getBusPosByVehId') || c.url.includes('op=bus') ? Response.json({ msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ vehId: '109042031', stOrd, stopFlag: '0', dataTm }] } })
        : c.url === endpoint ? new Response(null, { status: 201 })
        : undefined);
      return handleTick(new Request('https://x.test/api/alerts/tick', { method: 'POST' }), env, w.f, () => NOW).then(() => w.calls);
    };
    it('is known to have passed it, and the rider is told', async () => {
      const calls = await run('16');
      expect([of(calls, 'getBusPosByVehId').length, of(calls, endpoint).length, calls.at(-1)!.method]).toEqual([1, 1, 'DELETE']);
    });
    it('is found the other way too, when Seoul cannot be reached from here', async () => {
      const [calls, plain] = [await run('16', {}, undefined, true), await run('16')];
      expect([of(calls, '/api/seoul-bus?op=station').length, of(calls, '/api/seoul-bus?op=bus').length, of(calls, endpoint).length, calls.at(-1)!.method]).toEqual([1, 1, 1, 'DELETE']);
      // One look counts once towards the day's share, whichever way it went.
      expect(of(calls, 'use_alert_call').length).toBe(of(plain, 'use_alert_call').length);
    });
    it('is known to be on its way, and announced in time', async () => {
      const far = await run('5');
      expect(of(far, endpoint)).toHaveLength(0);
      expect(far.at(-1)).toMatchObject({ method: 'PATCH', body: { due_at: new Date(NOW + 900_000).toISOString() } });
      expect((await run('14')).filter((c) => c.method === 'PATCH')[0]).toMatchObject({ body: { told: true } });
    });
    it('is told apart when the stop says "[1번째 전]", which it does from two stops ahead on', async () => {
      const mine = { vehicle: '109042251' };
      const soon = { ...stop, msgBody: { itemList: [{ busRouteId: '100100021', staOrd: '15', arrmsg1: '3분후[1번째 전]', traTime1: '180', vehId1: '109042251' }] } };
      const said = async (stOrd: string, dataTm = '20261225115950') => {
        const bodies: unknown[] = [];
        const w = world((c) =>
          c.url.includes('claim_ride_alerts') ? Response.json([bus(mine)])
          : c.url.includes('getStationByUid') ? Response.json(soon)
          : c.url.includes('getBusPosByVehId') ? Response.json({ msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ vehId: '109042251', stOrd, stopFlag: '1', dataTm }] } })
          : c.url === endpoint ? new Response(null, { status: 201 })
          : undefined);
        await handleTick(new Request('https://x.test/api/alerts/tick', { method: 'POST' }), env, w.f, () => NOW);
        for (const c of w.calls) if (c.method === 'PATCH') bodies.push((c.body as { told?: boolean }).told ?? false);
        return [of(w.calls, 'getBusPosByVehId').length, of(w.calls, endpoint).length, bodies[0]];
      };
      expect(await said('13')).toEqual([1, 1, true]);
      expect(await said('14')).toEqual([1, 1, true]);
      expect(await said('11')).toEqual([1, 0, false]); // further than the stop says
      expect(await said('11', '20261225115800')).toEqual([1, 1, true]); // two minutes old: the stop is believed
      const listed = [{ routeId: '100100021', stopOrder: 15, vehicles: [{ vehId: '7', message: '3분후[1번째 전]', seconds: 180 }] }] as unknown as BusRouteArrival[];
      const see = (onRoute: Seen | null) => seeBus({ goal: 'ALIGHT', vehicle: '7', told: false }, listed, NOW, NOW, onRoute);
      expect([see({ at: 'ready', left: 2 }), see(null), see({ at: 'gone' })]).toEqual([{ at: 'ready', left: 2 }, { at: 'ready' }, { at: 'ready' }]);
      // "곧 도착" is said at once, whatever the position says; one that differs gives no number.
      const at = (onRoute: Seen | null, r: object = {}) => seeBus({ goal: 'ALIGHT', vehicle: '7', told: false, ...r }, [{ ...listed[0]!, vehicles: [{ vehId: '7', message: '곧 도착', seconds: null }] }] as unknown as BusRouteArrival[], NOW, NOW, onRoute);
      expect([at({ at: 'near' }), at({ at: 'ready', left: 2 }), at({ at: 'ready', left: 1 }), at({ at: 'now' })]).toEqual([{ at: 'ready' }, { at: 'ready' }, { at: 'ready', left: 1 }, { at: 'now' }]);
      // Only for the rider it was asked for.
      expect([at({ at: 'ready', left: 1 }, { told: true }), at({ at: 'ready', left: 1 }, { goal: 'BOARD' })]).toEqual([{ at: 'now' }, { at: 'now' }]);
    });
    it('is not guessed at from an old report or without its route', async () => {
      for (const calls of [await run('90'), await run('16', {}, '20261225115000'), await run('16', { before: [] })]) {
        expect(of(calls, endpoint)).toHaveLength(0);
        expect(calls.at(-1)!.method).toBe('PATCH');
      }
      expect(of(await run('16', { before: [] }), 'getBusPosByVehId')).toHaveLength(0);
    });
  });
  it('does nothing without a ride', async () => expect(await tick([], {})).toHaveLength(1));
});
