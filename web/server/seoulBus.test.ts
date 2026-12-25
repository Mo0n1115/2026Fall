import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleBusArrivals } from './busArrivals';
import { handleSeoulBus, seoulBus } from './seoulBus';
import { handleBusPosition } from './transitExtra';

const env = { DATA_GO_KR_API_KEY: 'se+cr/et=' };
const req = (path: string, headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) => new Request(`https://x.test${path}`, { headers });
const body = { msgHeader: { headerCd: '0' }, msgBody: { itemList: [{ vehId: '111033115' }] } };
/** Seoul cannot be reached from here; the other function answers with `relay`, or not either. */
const cutOff = (relay: (() => Response) | null) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('ws.bus.go.kr') || !relay) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
    return relay();
  }) as unknown as typeof fetch;
  return { f, calls };
};

describe('the way to Seoul buses', () => {
  let warned: ReturnType<typeof vi.spyOn>;
  beforeEach(() => void (warned = vi.spyOn(console, 'warn').mockImplementation(() => {})));
  afterEach(() => vi.restoreAllMocks());

  it('goes through the other function when there is no connection', async () => {
    const { f, calls } = cutOff(() => Response.json(body));
    expect(await (await handleBusPosition(req('/api/buspos?vehId=111033115'), env, f)).json()).toMatchObject({ rows: [{ vehId: '111033115' }] });
    expect(calls.map((c) => c.url.split('?')[0])).toEqual(['http://ws.bus.go.kr/api/rest/buspos/getBusPosByVehId', 'https://teum.m0on1115.com/api/seoul-bus']);
    // The key goes to Seoul only, and not into the log.
    expect(calls[1]!.url).toBe('https://teum.m0on1115.com/api/seoul-bus?op=bus&id=111033115');
    expect(JSON.stringify(warned.mock.calls)).toBe('[["seoul bus not reached: UND_ERR_CONNECT_TIMEOUT"]]');
    // Its caller check lets this through.
    expect((await handleSeoulBus(new Request('https://teum.m0on1115.com/api/seoul-bus?op=bus&id=1', calls[1]!.init), env, f)).status).toBe(400);
  });
  it('asks once when Seoul answers, even with a refusal', async () => {
    const f = vi.fn(async () => new Response('<errMsg>no</errMsg>', { status: 500 })) as unknown as typeof fetch;
    expect((await seoulBus('route', '100100021', 'k', f)).status).toBe(500);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('says the source is down when neither way works', async () => {
    for (const relay of [null, () => Response.json({ error: 'upstream-unreachable' }, { status: 502 })]) {
      const { f, calls } = cutOff(relay);
      expect(await (await handleBusPosition(req('/api/buspos?routeId=100100021'), env, f)).json()).toMatchObject({ rows: [], upstreamError: 'upstream-unreachable' });
      expect((await handleBusArrivals(req('/api/arrivals/bus?arsId=09005'), env, f)).status).toBe(502);
      expect(calls).toHaveLength(4);
    }
  });
  it('answers for others without passing the question on, and takes numbers only', async () => {
    const { f, calls } = cutOff(() => Response.json(body));
    expect((await handleSeoulBus(req('/api/seoul-bus?op=station&id=09005'), env, f)).status).toBe(502);
    expect(calls).toHaveLength(1);
    const ok = vi.fn(async () => new Response(`{"k":"se+cr/et= ${encodeURIComponent('se+cr/et=')}"}`)) as unknown as typeof fetch;
    expect(await (await handleSeoulBus(req('/api/seoul-bus?op=station&id=09005'), env, ok)).text()).toBe('{"k":"*** ***"}');
    for (const q of ['op=toString&id=09005', 'op=station&id=0900', 'op=bus&id=1%26a=2', 'id=09005']) expect((await handleSeoulBus(req(`/api/seoul-bus?${q}`), env, ok)).status).toBe(400);
    expect((await handleSeoulBus(req('/api/seoul-bus?op=station&id=09005', { origin: 'https://evil.test' }), env, ok)).status).toBe(403);
    expect(ok).toHaveBeenCalledTimes(1);
  });
});
