import { LINE4_MEASURED, SLOT_MS } from '../src/domain/line4.js';
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import type { StoreEnv } from './store.js';

const DAY_SLOTS = (24 * 3600_000) / SLOT_MS;
const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/**
 * POST /api/car (beta): points people who board the same line 4 platform around the same time to
 * different cars, all of them less crowded than the train. Only a count per car is kept.
 */
export async function handleCar(request: Request, env: ProxyEnv & StoreEnv, f: typeof fetch = fetch, now = Date.now()): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !secret || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) return json({ error: 'not-configured' }, 503);

  const text = await request.text().catch(() => '');
  let q: { station?: unknown; way?: unknown; slot?: unknown; cars?: unknown; loads?: unknown } | null = null;
  try {
    if (text.length <= 500) q = JSON.parse(text);
  } catch {
    /* refused below */
  }
  const at = Math.floor(now / SLOT_MS);
  const cars = Array.isArray(q?.cars) ? q.cars : [];
  const loads = Array.isArray(q?.loads) ? q.loads : [];
  // Known stations and one day of slots only, so made-up requests cannot fill the table.
  if (
    !LINE4_MEASURED.includes(q?.station as string) ||
    !whole(q?.way, 1, 2) ||
    !whole(q?.slot, at - 1, at + DAY_SLOTS) ||
    cars.length < 2 ||
    cars.length !== loads.length ||
    new Set(cars).size !== cars.length ||
    !cars.every((c) => whole(c, 1, 10)) ||
    !loads.every((l) => whole(l, 0, 300))
  )
    return json({ error: 'bad-query' }, 400);

  try {
    const res = await f(`${url}/rest/v1/rpc/claim_car`, {
      method: 'POST',
      headers: { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_station: q!.station, p_way: q!.way, p_slot: q!.slot, p_cars: cars, p_loads: loads }),
      signal: AbortSignal.timeout(2000),
    });
    const car: unknown = res.ok ? await res.json() : null;
    return (cars as unknown[]).includes(car) ? json({ car }) : json({ error: 'database' }, 502);
  } catch {
    return json({ error: 'database' }, 502);
  }
}
