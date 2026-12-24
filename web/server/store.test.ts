import { describe, expect, it, vi } from 'vitest';
import { stored } from './store';

const env = { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
const res = (body: unknown) => new Response(JSON.stringify(body));
const now = Date.parse('2026-12-24T00:00:00Z');

describe('stored', () => {
  it('answers from the database while the copy is fresh', async () => {
    const f = vi.fn(async () => res([{ rows: [{ a: 1 }], fetched_at: '2026-12-20T00:00:00Z' }]));
    const load = vi.fn();
    expect(await stored(env, 'k', 30 * 864e5, load, f as never, now)).toEqual({ rows: [{ a: 1 }] });
    expect(load).not.toHaveBeenCalled();
  });
  it('saves what it loads', async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => (init?.method === 'POST' ? new Response(null, { status: 201 }) : res([])));
    await stored(env, 'k', 1000, async () => ({ rows: [{ a: 2 }] }), f as never, now);
    expect(JSON.parse(f.mock.calls[1]![1]!.body as string)).toMatchObject({ cache_key: 'k', rows: [{ a: 2 }] });
  });
  it('keeps an old copy when the source fails, and never saves the failure', async () => {
    const f = vi.fn(async () => res([{ rows: [{ a: 1 }], fetched_at: '2026-01-01T00:00:00Z' }]));
    expect(await stored(env, 'k', 1000, async () => ({ rows: [], error: 'x' }), f as never, now)).toEqual({ rows: [{ a: 1 }] });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('goes to the source without the settings', async () => {
    const f = vi.fn();
    expect(await stored({}, 'k', 1000, async () => ({ rows: [] }), f as never, now)).toEqual({ rows: [] });
    expect(f).not.toHaveBeenCalled();
  });
});
