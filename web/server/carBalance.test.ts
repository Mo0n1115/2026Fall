import { describe, expect, it } from 'vitest';
import { handleCar } from './carBalance';

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const now = Date.parse('2026-12-02T08:10:00+09:00');
const slot = Math.floor(now / 600_000);
const good = { station: '서울', way: 1, slot, cars: [1, 10], loads: [91, 91] };
async function ask(body: unknown, { answer = 10 as unknown, status = 200, method = 'POST', site = 'same-origin' } = {}) {
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => (sent.push(String(init.body)), Response.json(answer, { status }))) as unknown as typeof fetch;
  const init = { method, headers: { 'sec-fetch-site': site }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) };
  const res = await handleCar(new Request('https://x.test/api/car', init), env, f, now);
  return { status: res.status, body: (await res.json()) as { car?: number }, sent };
}

describe('handleCar', () => {
  it('passes the cars on and returns the one given', async () => {
    const r = await ask(good);
    expect(r).toMatchObject({ status: 200, body: { car: 10 } });
    expect(JSON.parse(r.sent[0]!)).toEqual({ p_station: '서울', p_way: 1, p_slot: slot, p_cars: [1, 10], p_loads: [91, 91] });
  });
  it('refuses anything that could fill the table or skew the choice, without asking the database', async () => {
    const bad = [{ station: '강남' }, { station: '서울역' }, { way: 3 }, { slot: slot - 2 }, { slot: slot + 200 }, { slot: 1.5 }, { cars: [1] }, { cars: [1, 1] }, { cars: [0, 1] }, { loads: [1] }, { loads: [1, 999] }, { loads: [1, '2'] }];
    for (const b of [...bad.map((x) => ({ ...good, ...x })), null, 'x'.repeat(600)]) {
      const r = await ask(b);
      expect([r.status, r.sent.length]).toEqual([400, 0]);
    }
  });
  it('answers only this site, by POST', async () => {
    expect((await ask(good, { method: 'GET' })).status).toBe(405);
    expect((await ask(good, { site: 'cross-site' })).status).toBe(403);
  });
  it('is an error when the database fails or names a car that was not offered', async () => {
    expect((await ask(good, { status: 404 })).status).toBe(502);
    expect((await ask(good, { answer: 5 })).status).toBe(502);
  });
});
