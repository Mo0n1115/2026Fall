import { describe, expect, it, vi } from 'vitest';
import { handleAuth, handleSaved, openSession, sealSession } from './auth';

const env = { KAKAO_REST_API_KEY: 'k', SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
const req = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  new Request(`https://teum.test${path}`, { ...init, headers: { 'sec-fetch-site': 'same-origin', ...init.headers } });
const signedIn = async () => `teum_session=${await sealSession({ u: 7, n: 'me', exp: 4e9 }, 'secret')}`;

describe('session', () => {
  it('rejects a changed or expired token', async () => {
    const t = await sealSession({ u: 1, n: 'a', exp: 100 }, 's');
    expect(await openSession(t, 's', 0)).toMatchObject({ u: 1 });
    expect(await openSession(t, 'other', 0)).toBeNull();
    expect(await openSession(`x${t}`, 's', 0)).toBeNull();
    expect(await openSession(t, 's', 200_000)).toBeNull();
  });
});

describe('login', () => {
  it('sends to Kakao with a state kept in a cookie', async () => {
    const res = await handleAuth(req('/api/auth/login'), env);
    const state = new URL(res.headers.get('location')!).searchParams.get('state')!;
    expect(res.headers.get('set-cookie')).toContain(`teum_state=${state}`);
  });
  it('refuses a callback whose state does not match', async () => {
    const f = vi.fn();
    const res = await handleAuth(req('/api/auth/callback?code=c&state=a', { headers: { cookie: 'teum_state=b' } }), env, f as never);
    expect(res.headers.get('location')).toBe('/?login=failed');
    expect(f).not.toHaveBeenCalled();
  });
  it('signs in', async () => {
    const f = vi.fn(async (u: string) => new Response(JSON.stringify(u.includes('oauth') ? { access_token: 't' } : { id: 7 })));
    const res = await handleAuth(req('/api/auth/callback?code=c&state=a', { headers: { cookie: 'teum_state=a' } }), env, f as never);
    expect(res.headers.get('location')).toBe('/?login=done');
    expect(res.headers.get('set-cookie')).toContain('teum_session=');
  });
});

describe('saved routes', () => {
  it('needs a session and the same origin', async () => {
    expect((await handleSaved(req('/api/saved'), env)).status).toBe(401);
    expect((await handleSaved(new Request('https://teum.test/api/saved'), env)).status).toBe(403);
  });
  it('stores only the typed words and place ids, for the signed-in user', async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) => new Response(init?.method === 'POST' ? null : '[]', { status: init?.method === 'POST' ? 201 : 200 }));
    const body = JSON.stringify({ name: '등교', places: [{ q: '서울역', id: 'kakao:1', name: 'x', position: [1, 2] }, { current: true }] });
    const res = await handleSaved(req('/api/saved', { method: 'POST', body, headers: { cookie: await signedIn() } }), env, f as never);
    expect(res.status).toBe(200);
    expect(JSON.parse(f.mock.calls[1]![1]!.body as string)).toEqual({ user_id: 7, name: '등교', places: [{ q: '서울역', id: 'kakao:1' }, { current: true }], preference: 'comfort' });
  });
  it('deletes only the user’s own row', async () => {
    const f = vi.fn(async (_u: string) => new Response(null, { status: 204 }));
    await handleSaved(req(`/api/saved?id=${'a'.repeat(36)}`, { method: 'DELETE', headers: { cookie: await signedIn() } }), env, f as never);
    expect(f.mock.calls[0]![0]).toContain('user_id=eq.7&id=eq.');
  });
});
