import { createHash } from 'node:crypto';
import { stationKey } from '../src/domain/trainTracking.js';
import { stopArrivals, type BusEnv, type BusRouteArrival } from './busArrivals.js';
import { isAllowedCaller, json } from './odsayProxy.js';
import type { StoreEnv } from './store.js';
import { apiStation, stationArrivals, type SubwayEnv, type SubwayTrain } from './subwayArrivals.js';
import { linePositions, type TrainPosition } from './subwayPosition.js';
import { lastStop, type LastStop } from './transitExtra.js';
import { pushKeys, pushRequest, type Address } from './webPush.js';

/**
 * Push messages along the whole trip, so they also arrive with the screen off or another app open:
 * the vehicle to get on is near, get off after one more stop, where to walk then, and the arrival.
 * The phone sends the vehicle; from then on the server follows it (table `ride_alerts`, woken by the
 * database every 30 seconds while one is due). On foot nobody can be followed: a page has no position
 * with the screen off, so the arrival goes by the walking time.
 */
export type AlertEnv = SubwayEnv & BusEnv & StoreEnv;

export interface Ride {
  /**
   * Waiting for it at `stop`, riding it to `stop`, or walking to the destination. ALIGHT with WALK is a ride
   * on a vehicle nobody could tell: it goes by the time at which the stop before should be reached.
   */
  goal: 'BOARD' | 'ALIGHT' | 'ARRIVE';
  kind: 'SUBWAY' | 'BUS' | 'WALK';
  /** What is asked about: the station (getting on) or line (getting off), or the number of a Seoul bus stop. */
  place: string;
  vehicle: string;
  stop: string;
  /** Getting on: the vehicle in words, e.g. "4호선 당고개행 열차". */
  label: string;
  /** Getting off: where to walk then, as a sentence. */
  after: string;
  /** Seconds of that walk, when it leads to the destination. */
  walk: number | null;
  /** Getting off a train: up to two stations before `stop`, nearest first. Off a bus: the id of its route, when known. */
  before: string[];
}
interface Row extends Ride {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  due_at: string;
  misses: number;
  lost: boolean;
  /** Told to get ready to get off. */
  told: boolean;
  /** Looks since it was first seen close to the stop. */
  near: number;
}
export interface Message {
  title: string;
  body: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** The database wakes this every 30 seconds; a little less, so the next round is not missed. */
const SOON = 25 * SECOND;
/** A position this old says nothing about where the train is now. */
const STALE = 3 * MINUTE;
/** About one stop, where only a time is given. */
const ONE_STOP = 120 * SECOND;
/** Stops past the rider's own; looks are never so far apart that a bus gets further unseen. */
const JUST_PASSED = 6;
/** About four minutes of looks: longer than an express train needs between two of its stops. */
const PASSED = 9;
/** Of 1,000 a day, which the arrivals on screen need too. */
const DAILY = 400;

/**
 * `left` is how many stops a bus has to go, when its place on the route is known.
 * `far` looks again when half the remaining time has gone, `near` at the next round; the rest is said at once.
 */
export type Seen = { at: 'miss' } | { at: 'far'; dueAt?: number } | { at: 'near' } | { at: 'ready'; left?: number } | { at: 'now' } | { at: 'gone' };

/** A train on its way to where the rider gets off. Status: 0 entering, 1 stopped, 2 left, 3 left the station before. */
export function seeTrain(ride: Pick<Ride, 'vehicle' | 'stop' | 'before'>, trains: TrainPosition[], now: number): Seen {
  const train = trains.find((t) => t.trainNo === ride.vehicle);
  if (!train || (train.receivedAt !== null && now - train.receivedAt > STALE)) return { at: 'miss' };
  const here = stationKey(train.station);
  const [one, two] = ride.before.map(stationKey);
  if (here === stationKey(ride.stop)) return { at: train.status === '2' ? 'gone' : train.status === '3' ? 'ready' : 'now' };
  // Said from the station before on: once the train has left it, one late round would be too late.
  if (here === one && train.status !== '3') return { at: 'ready' };
  return { at: here === one || here === two ? 'near' : 'far' };
}

/** A train on its way to where the rider gets on. Codes: 0 entering, 1 stopped, 2 left, 3–5 at the station before. */
export function seeArrival(ride: Pick<Ride, 'vehicle'>, trains: SubwayTrain[], now: number): Seen {
  const train = trains.find((t) => t.trainNo === ride.vehicle);
  if (!train || (train.receivedAt !== null && now - train.receivedAt > STALE)) return { at: 'miss' };
  if (train.code === '2') return { at: 'gone' };
  if (train.code === '0' || train.code === '1') return { at: 'now' };
  if (['3', '4', '5'].includes(train.code)) return { at: 'ready' };
  if (train.seconds === null) return { at: Number(train.message.match(/\[(\d+)\]번째 전역/)?.[1] ?? 9) <= 3 ? 'near' : 'far' };
  const dueAt = (train.receivedAt ?? now) + train.seconds * SECOND;
  return dueAt - now <= ONE_STOP ? { at: 'ready' } : { at: 'far', dueAt };
}

/** A bus by the stops of its route still to come, `order` being that of the rider's stop. */
export function seeOnRoute(last: LastStop, order: number, now: number): Seen | null {
  const left = order - last.order;
  // Far behind it, the bus may be at the garage or on the round before this one: that says nothing.
  if (left < -JUST_PASSED) return null;
  if (left < 0 || (left === 0 && !last.stopped)) return { at: 'gone' };
  if (left === 0) return { at: 'now' };
  // Two stops on, it is about to come to the one before: the same as "[1번째 전]" in the arrivals.
  if (left <= 2) return { at: 'ready', left };
  return left <= 4 ? { at: 'near' } : { at: 'far', dueAt: now + left * 90 * SECOND };
}

/**
 * A stop lists only the next two buses of each route. One that is not there is either still far from where the
 * rider gets off or already past it: its place on the route tells which.
 */
export function seeBus(ride: Pick<Row, 'goal' | 'vehicle' | 'told'>, routes: BusRouteArrival[], now: number, dueAt: number, onRoute: Seen | null = null): Seen {
  const bus = routes.flatMap((r) => r.vehicles).find((v) => v.vehId === ride.vehicle);
  if (!bus && ride.told) return { at: 'gone' };
  if (!bus && onRoute) return onRoute;
  // The arrivals say "[1번째 전]" from two stops ahead on: where the bus is tells one from two.
  // "곧 도착" is never put off by it, nor contradicted.
  const sure = ride.goal === 'ALIGHT' && !ride.told ? onRoute : null;
  const soon = !!bus && /곧 도착/.test(bus.message);
  if (bus && sure && (sure.at === 'now' || (sure.at === 'ready' && !(soon && sure.left === 2)) || (sure.at === 'near' && !soon))) return sure;
  if (!bus) return { at: ride.goal === 'ALIGHT' && now < dueAt + 5 * MINUTE ? 'far' : 'miss' };
  // Told by the stops on its way, not by the time: "곧 도착" may come a stop too early for "get off now".
  if (soon) return { at: ride.goal === 'BOARD' || ride.told ? 'now' : 'ready' };
  const stops = Number(bus.message.match(/\[(\d+)번째 전\]/)?.[1] ?? NaN);
  const left = bus.seconds === null ? NaN : bus.seconds * SECOND;
  if (Number.isNaN(stops) ? left <= ONE_STOP : stops <= 1) return { at: 'ready' };
  if (stops <= 3) return { at: 'near' };
  return { at: 'far', ...(left ? { dueAt: now + left } : {}) };
}

/** Half the time that is left, so a vehicle running early is still seen in time. */
export const nextLook = (kind: Ride['kind'], dueAt: number, now: number) =>
  now + Math.max(dueAt < now ? MINUTE : SOON, Math.min((dueAt - now) / 2, (kind === 'BUS' ? 2.5 : 5) * MINUTE));

/** What to say and when to look again; without `keep` it is over and forgotten. */
export interface Outcome {
  say?: Message;
  keep?: Partial<Pick<Row, 'goal' | 'kind' | 'place' | 'vehicle' | 'lost' | 'told' | 'near' | 'misses'>> & { check_at: number; due_at?: number; expires_at?: number };
}

export function decide(row: Pick<Row, 'goal' | 'kind' | 'stop' | 'label' | 'after' | 'walk' | 'misses' | 'lost' | 'told' | 'near'>, seen: Seen, dueAt: number, now: number): Outcome {
  if (row.goal === 'ARRIVE') return { say: { title: '도착할 시간입니다', body: '목적지에 도착했다면 틈에서 안내를 마쳐 주세요' } };
  const { lost, near } = row;
  const on = row.goal === 'BOARD';
  const where = row.kind === 'SUBWAY' ? `${row.stop.replace(/역$/, '')}역` : `${row.stop} 정류장`;
  // Off the last vehicle, only the walk to the destination is left.
  const walking = (more: number): Pick<Outcome, 'keep'> =>
    row.walk === null ? {} : { keep: { goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '', check_at: now + row.walk * SECOND + more, expires_at: now + row.walk * SECOND + 30 * MINUTE } as const };
  if (row.kind === 'WALK') return { say: { title: '곧 하차할 시간입니다', body: `예상 시간 기준입니다. ${row.stop}에 가까워졌는지 확인해 주세요.` }, ...walking(3 * MINUTE) };
  switch (seen.at) {
    case 'ready':
      if (on) return { say: { title: row.kind === 'SUBWAY' ? '곧 지하철이 도착합니다' : '곧 버스가 도착합니다', body: `${row.label} · ${where}에서 탈 준비를 해 주세요` } };
      if (row.told) return { keep: { misses: 0, check_at: now + SOON } };
      return { say: { title: row.kind === 'SUBWAY' ? '1개 역 뒤 하차하세요' : seen.left ? `${seen.left}정거장 뒤 하차하세요` : '곧 하차하세요', body: row.kind === 'BUS' && !seen.left ? `1~2정거장 뒤 ${where}에서 내리세요` : `${where}에서 내리세요` }, keep: { told: true, near: near || 1, misses: 0, check_at: now + SOON } };
    case 'now':
      if (on) return { say: { title: '지금 타세요', body: `${row.label} · ${where}에 도착합니다` } };
      return { say: { title: '지금 내리세요', body: row.after ? `${where}에 도착합니다. ${row.after}` : `${where}에 도착합니다` }, ...walking(MINUTE) };
    case 'gone':
      if (row.told) return { ...(row.after ? { say: { title: '이제 걸으세요', body: row.after } } : {}), ...walking(0) };
      return on ? {} : { say: { title: '내릴 곳을 지났을 수 있습니다', body: `${where}을 지났는지 확인해 주세요` } };
    case 'miss': {
      const misses = row.misses + 1;
      if (row.told && misses >= 3) return decide(row, { at: 'gone' }, dueAt, now);
      if (misses < 3) return { keep: { lost, near, misses, check_at: now + SOON } };
      // Silence would be taken for "not there yet".
      const say = lost ? undefined : { title: '차량 위치를 확인하지 못했습니다', body: on ? '승차 알림이 오지 않을 수 있습니다. 도착 안내판을 확인해 주세요.' : `하차 알림이 오지 않을 수 있습니다. ${where}까지 안내 방송을 확인해 주세요.` };
      return { say, ...(on || misses >= 20 ? {} : { keep: { lost: true, near, misses, check_at: now + MINUTE } }) };
    }
    case 'near':
      return { keep: { lost, near: near || 1, misses: 0, check_at: now + SOON } };
    case 'far': {
      // Close before and not now: between stations it does not stop at, or past the stop while it could not be seen.
      if (near >= PASSED) return decide(row, { at: 'gone' }, dueAt, now);
      if (near && row.kind === 'SUBWAY') return { keep: { lost, near: near + 1, misses: 0, check_at: now + SOON } };
      const due = seen.dueAt ?? dueAt;
      return { keep: { lost, near, misses: 0, check_at: nextLook(row.kind, due, now), ...(seen.dueAt ? { due_at: due } : {}) } };
    }
  }
}

/** The push services of Chrome, Edge, Samsung Internet, Firefox and Safari: the server calls nothing else. */
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

export function readAddress(v: unknown): Address | null {
  const s = v as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const { endpoint, keys } = s ?? {};
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.port || url.username || !SERVICES.test(url.hostname)) return null;
  if (typeof keys?.p256dh !== 'string' || !/^[\w-]{80,95}=*$/.test(keys.p256dh) || typeof keys.auth !== 'string' || !/^[\w-]{20,30}=*$/.test(keys.auth)) return null;
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth };
}

function readRide(v: unknown): (Ride & { seconds: number }) | null {
  const r = v as Record<string, unknown> | null;
  const text = (x: unknown, most: number): x is string => typeof x === 'string' && x.trim().length > 0 && x.length <= most && !/[\u0000-\u001f]/.test(x);
  if (!r || !text(r.stop, 40) || !['BOARD', 'ALIGHT', 'ARRIVE'].includes(r.goal as string) || !Number.isFinite(r.seconds) || (r.seconds as number) < 0 || (r.seconds as number) > 4 * 3600) return null;
  const seconds = r.seconds as number;
  if (r.goal === 'ARRIVE') return { goal: 'ARRIVE', kind: 'WALK', place: '', vehicle: '', stop: r.stop, label: '', after: '', walk: null, before: [], seconds };
  const board = r.goal === 'BOARD';
  const walk = r.walk ?? null, after = r.after ?? '';
  if (after !== '' && !text(after, 80)) return null;
  if (walk !== null && !(Number.isInteger(walk) && (walk as number) >= 0 && (walk as number) <= 4 * 3600)) return null;
  if (board && !text(r.label, 40)) return null;
  const before = !board && Array.isArray(r.before) ? r.before : [];
  if (before.length > 2 || !before.every((b) => text(b, 40))) return null;
  if (r.kind === 'WALK') return board ? null : { goal: 'ALIGHT', kind: 'WALK', place: '', vehicle: '', stop: r.stop, label: '', after: '', walk: walk as number | null, before: [], seconds };
  if (r.kind === 'BUS' && !(before.length === 0 || (before.length === 1 && /^\d{6,12}$/.test(before[0] as string)))) return null;
  const ok =
    r.kind === 'SUBWAY'
      ? typeof r.place === 'string' && /^[가-힣A-Za-z0-9 ()·.,-]{1,30}$/.test(r.place) && /^[A-Za-z0-9]{1,8}$/.test(String(r.vehicle)) && (board || before.length > 0)
      : r.kind === 'BUS' && /^\d{5}$/.test(String(r.place)) && /^\d{5,12}$/.test(String(r.vehicle));
  return ok ? { goal: r.goal as Ride['goal'], kind: r.kind as Ride['kind'], place: r.place as string, vehicle: String(r.vehicle), stop: r.stop, label: board ? (r.label as string) : '', after: board ? '' : (after as string), walk: board ? null : (walk as number | null), before: before as string[], seconds } : null;
}

const SITE = 'https://teum.m0on1115.com';

/** 'gone' when the browser no longer takes messages at this address. */
async function push(to: Address, message: Message, secret: string, f: typeof fetch): Promise<'sent' | 'gone' | 'failed'> {
  try {
    // Two minutes: a later one would point at the wrong stop.
    const res = await f(to.endpoint, { ...pushRequest(to, JSON.stringify(message), pushKeys(secret), SITE, 120), signal: AbortSignal.timeout(5000) });
    if (!res.ok) console.warn('push refused', new URL(to.endpoint).hostname, res.status);
    return res.ok ? 'sent' : [403, 404, 410].includes(res.status) ? 'gone' : 'failed';
  } catch (e) {
    console.warn('push failed', e instanceof Error ? e.message : '');
    return 'failed';
  }
}

const settings = (env: AlertEnv) => {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return secret && url && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ? { url, secret } : null;
};
type Settings = NonNullable<ReturnType<typeof settings>>;
async function db(s: Settings, f: typeof fetch, path: string, method: string, body?: object): Promise<unknown> {
  const res = await f(`${s.url}/rest/v1/${path}`, {
    method,
    headers: { apikey: s.secret, Authorization: `Bearer ${s.secret}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const idOf = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');

/** GET: the public key. POST: a ride to follow, or `test` to say hello. DELETE: the ride is over. */
export async function handleAlerts(request: Request, env: AlertEnv, f: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const s = settings(env);
  if (!s) return json({ error: 'not-configured' }, 503);
  if (request.method === 'GET') return json({ key: pushKeys(s.secret).publicKey });

  const text = await request.text().catch(() => '');
  let q: Record<string, unknown> | null = null;
  try {
    if (text.length <= 3000) q = JSON.parse(text);
  } catch {
    /* refused below */
  }
  const to = readAddress(q?.subscription);
  if (!to) return json({ error: 'bad-subscription' }, 400);
  try {
    if (request.method === 'DELETE') {
      await db(s, f, `ride_alerts?id=eq.${idOf(to.endpoint)}`, 'DELETE');
      return json({ ok: true });
    }
    if (q!.test === true) {
      const sent = await push(to, { title: '길 안내 알림을 켰습니다', body: '타기 전, 내리기 전, 걸을 때와 도착할 때 알려 드립니다' }, s.secret, f);
      return sent === 'sent' ? json({ ok: true }) : json({ error: 'push-failed' }, 502);
    }
    const ride = readRide(q!.ride);
    if (!ride) return json({ error: 'bad-ride' }, 400);
    const { seconds, ...what } = ride;
    const due = now + seconds * SECOND;
    // The phone may not know how far a vehicle to get off is, so it is looked at right away.
    const saved = await db(s, f, 'rpc/save_ride_alert', 'POST', {
      p: { id: idOf(to.endpoint), ...to, ...what, due_at: iso(due), check_at: iso(ride.kind === 'WALK' ? due : ride.goal === 'ALIGHT' ? now : nextLook(ride.kind, due, now)), expires_at: iso(due + 40 * MINUTE) },
    });
    return saved === true ? json({ ok: true }) : json({ error: 'busy' }, 503);
  } catch {
    return json({ error: 'database' }, 502);
  }
}
const iso = (t: number) => new Date(t).toISOString();

/** POST /api/alerts/tick, from the database. Open to anyone: rides that are not due are not handed out. */
export async function handleTick(request: Request, env: AlertEnv, f: typeof fetch = fetch, clock: () => number = Date.now): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  const s = settings(env);
  if (!s) return json({ error: 'not-configured' }, 503);
  let rows: Row[];
  try {
    rows = (await db(s, f, 'rpc/claim_ride_alerts', 'POST', {})) as Row[];
  } catch {
    return json({ error: 'database' }, 502);
  }
  // Riders of one line, or to one stop, share a single question.
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${r.kind}|${r.kind === 'SUBWAY' ? r.goal : ''}|${r.place}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  await Promise.allSettled(
    [...groups.values()].map(async (list) => {
      const see = await look(list, env, s, f, clock);
      const now = clock();
      await Promise.allSettled(
        list.map(async (row) => {
          const dueAt = Date.parse(row.due_at);
          const out = decide(row, see(row, now, dueAt), dueAt, now);
          const sent = out.say ? await push(row, out.say, s.secret, f) : 'sent';
          // The phone may have sent another ride meanwhile: that one is left alone.
          const same = `ride_alerts?id=eq.${row.id}&goal=eq.${row.goal}&kind=eq.${row.kind}&vehicle=eq.${encodeURIComponent(row.vehicle)}&stop=eq.${encodeURIComponent(row.stop)}`;
          if (sent === 'gone' || (!out.keep && sent === 'sent')) return db(s, f, same, 'DELETE');
          // Not delivered: said again at the next round.
          if (sent === 'failed') return db(s, f, same, 'PATCH', { check_at: iso(now + SOON) });
          const { check_at, due_at, expires_at, ...rest } = out.keep!;
          return db(s, f, same, 'PATCH', { ...rest, check_at: iso(check_at), ...(due_at ? { due_at: iso(due_at) } : {}), ...(expires_at ? { expires_at: iso(expires_at) } : {}) });
        }),
      );
    }),
  );
  return json({ rides: rows.length });
}

/** Asks the source once; a failure or a used-up share of the daily limit counts as "not seen". */
async function look(list: Row[], env: AlertEnv, s: Settings, f: typeof fetch, clock: () => number): Promise<(row: Row, now: number, dueAt: number) => Seen> {
  const first = list[0]!;
  const miss = (): Seen => ({ at: 'miss' });
  if (first.kind === 'WALK') return () => ({ at: 'now' }); // its time has come
  const slow: typeof fetch = (url, init) => f(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(6000) });
  const key = (first.kind === 'SUBWAY' ? env.SEOUL_SUBWAY_API_KEY : env.DATA_GO_KR_API_KEY)?.trim();
  try {
    const allowed = async () => (await db(s, f, 'rpc/use_alert_call', 'POST', { p_source: first.kind, p_limit: DAILY })) === true;
    if (!key || !(await allowed())) return miss;
    if (first.kind === 'SUBWAY' && first.goal === 'BOARD') {
      const { trains } = await stationArrivals(apiStation(first.place), key, slow);
      return (row, now) => seeArrival(row, trains, now);
    }
    if (first.kind === 'SUBWAY') {
      const { trains } = await linePositions(first.place, key, slow);
      return (row, now) => seeTrain(row, trains, now);
    }
    const { routes, error, down } = await stopArrivals(first.place, key, slow);
    if (error || down) return miss;
    const listed = new Map(routes.flatMap((r) => r.vehicles.map((v) => [v.vehId, r] as const)));
    const places = new Map<string, Seen>();
    // Those that are not listed, and those about to be announced; each bus once, however many riders are on it.
    const unsure = new Map(
      list
        .filter((r) => r.goal === 'ALIGHT' && !r.told && (!listed.has(r.vehicle) || seeBus(r, routes, clock(), clock()).at === 'ready'))
        .map((r) => [r.vehicle, listed.get(r.vehicle) ?? routes.find((x) => x.routeId === r.before[0])]),
    );
    await Promise.allSettled(
      [...unsure].map(async ([vehicle, route]) => {
        const order = route?.stopOrder;
        const last = order && (await allowed()) ? await lastStop(vehicle, key, clock(), slow, listed.has(vehicle) ? MINUTE : undefined) : null;
        const seen = order && last ? seeOnRoute(last, order, clock()) : null;
        if (seen) places.set(vehicle, seen);
      }),
    );
    return (row, now, dueAt) => seeBus(row, routes, now, dueAt, places.get(row.vehicle));
  } catch {
    return miss;
  }
}
