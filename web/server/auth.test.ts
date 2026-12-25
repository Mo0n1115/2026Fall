import { describe, expect, it, vi } from 'vitest';
import { handleAuth, handleSaved, openSession, sealJoining, sealSession, type Joining } from './auth';
import { checkPassword, hashPassword } from './password';

const env = { KAKAO_REST_API_KEY: 'k', SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
const req = (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
  new Request(`https://teum.test${path}`, { ...init, headers: { 'sec-fetch-site': 'same-origin', ...init.headers } });
const account = '11111111-1111-1111-1111-111111111111';
const other = '22222222-2222-2222-2222-222222222222';
const signedIn = async () => `teum_session=${await sealSession({ a: account, n: 'me', exp: 4e9 }, 'secret')}`;
const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const post = (path: string, body: unknown, headers: Record<string, string> = {}) => req(path, { method: 'POST', body: JSON.stringify(body), headers });

/** A stand-in for Kakao, Google and the database. */
const fake = (claim: unknown = [], room = true, social: { known: boolean; named: boolean } = { known: true, named: true }) =>
  vi.fn(async (u: string, init?: RequestInit) => {
    if (u.includes('/token')) return res({ access_token: 't' });
    if (u.includes('kapi.kakao.com')) return res({ id: 7 });
    if (u.includes('userinfo')) return res({ sub: '123', name: 'G' });
    if (u.includes('rpc/ensure_identity')) return res(other);
    if (u.includes('rpc/claim_attempt')) return res(claim);
    if (u.includes('rpc/merge_accounts')) return new Response(null, { status: 204 });
    if (u.includes('&provider=eq.local&select=provider_id')) return res(social.named ? [{ provider_id: 'name' }] : []);
    if (/provider=eq\.(kakao|google)&provider_id/.test(u)) return res(social.known ? [{ account_id: other }] : []);
    if (u.includes('identities?account_id')) return res([{ provider: 'kakao', provider_id: '7', email: null, accounts: { session_version: 0 } }, { provider: 'local', provider_id: 'name', email: null, accounts: { session_version: 0 } }]);
    if (u.includes('accounts?id')) return res([{ session_version: 0 }]);
    if (u.includes('identities?provider=eq.local&email=')) return res(u.includes('known') ? [{ provider_id: 'name' }] : []);
    if (u.includes('rpc/claim_mail')) return res(true);
    if (u.includes('rpc/claim_signup')) return res(room);
    if (u.includes('email_tokens?')) return res([{ email: 'wait@x.com' }]);
    if (u.includes('rpc/reset_password')) return res(false);
    if (u.includes('identities?provider')) return res([]);
    if (u.includes('/accounts') && init?.method === 'POST') return res([{ id: account }], 201);
    if (u.includes('saved_routes') && (!init?.method || init.method === 'GET')) return res([]);
    return new Response(null, { status: 201 });
  });
const calls = (f: ReturnType<typeof fake>, part: string) => f.mock.calls.filter(([u]) => u.includes(part));

describe('session', () => {
  it('rejects a changed or expired token', async () => {
    const t = await sealSession({ a: account, n: 'a', exp: 100 }, 's');
    expect(await openSession(t, 's', 0)).toMatchObject({ a: account });
    expect(await openSession(t, 'other', 0)).toBeNull();
    expect(await openSession(`x${t}`, 's', 0)).toBeNull();
    expect(await openSession(t, 's', 200_000)).toBeNull();
  });
});

describe('password', () => {
  it('matches only itself', async () => {
    const stored = await hashPassword('correct horse', 1000);
    expect(stored).not.toContain('correct');
    expect(await checkPassword('correct horse', stored)).toBe(true);
    expect(await checkPassword('wrong horse!', stored)).toBe(false);
  });
  it('signs up and keeps only a hash', async () => {
    const f = fake();
    const out = await handleAuth(post('/api/auth/signup', { username: 'Heemun', password: 'long-enough' }), env, f as never);
    expect(out.headers.get('set-cookie')).toContain('teum_session=');
    const body = JSON.parse(calls(f, '/identities').at(-1)![1]!.body as string);
    expect(body).toMatchObject({ provider: 'local', provider_id: 'heemun', account_id: account });
    expect(body.secret).toMatch(/^pbkdf2\$600000\$/);
  });
  it('makes no account past the sign-up limit', async () => {
    const f = fake([], false);
    const out = await handleAuth(post('/api/auth/signup', { username: 'heemun', password: 'long-enough' }), env, f as never);
    expect([out.status, await out.json(), out.headers.get('set-cookie')]).toEqual([429, { error: 'signup-limit' }, null]);
    expect(f.mock.calls.filter(([, i]) => i?.method === 'POST' && !i.body?.toString().match(/^\{\}$/))).toHaveLength(0);
    expect(calls(f, '/accounts')).toHaveLength(0);
  });
  it('refuses a wrong password and short input', async () => {
    const f = fake([{ account_id: other, secret: await hashPassword('right-password', 1000) }]);
    expect((await handleAuth(post('/api/auth/password', { username: 'name', password: 'wrong-password' }), env, f as never)).status).toBe(401);
    expect((await handleAuth(post('/api/auth/password', { username: 'name', password: 'short' }), env, f as never)).status).toBe(400);
    expect(calls(f, 'merge_accounts')).toHaveLength(0);
  });
  it('merges the other account only when signed in', async () => {
    const f = fake([{ account_id: other, secret: await hashPassword('right-password', 1000) }]);
    const body = { username: 'name', password: 'right-password', link: true };
    expect((await handleAuth(post('/api/auth/password', body), env, f as never)).status).toBe(401);
    expect((await handleAuth(post('/api/auth/password', body, { cookie: await signedIn() }), env, f as never)).status).toBe(200);
    expect(JSON.parse(calls(f, 'merge_accounts')[0]![1]!.body as string)).toEqual({ keep: account, gone: other });
  });
});

describe('oauth', () => {
  const all = { ...env, GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' };
  const back = async (action: string, state: string, cookies: string, f = fake()) =>
    ({ f, out: await handleAuth(req(`/api/auth/${action}?code=c&state=${state}`, { headers: { cookie: cookies } }), all, f as never) });

  it('sends to the provider with a state kept in a cookie', async () => {
    const out = await handleAuth(req('/api/auth/google'), all);
    const to = new URL(out.headers.get('location')!);
    expect(to.host).toBe('accounts.google.com');
    expect(out.headers.get('set-cookie')).toContain(`teum_state=${to.searchParams.get('state')}`);
  });
  it('does not turn a failed link into a sign-in', async () => {
    const out = await handleAuth(req('/api/auth/google?link=1'), all);
    expect(out.headers.get('location')).toBe('/?login=relogin');
  });
  it('refuses a callback whose state does not match', async () => {
    const { f, out } = await back('callback', 'a', 'teum_state=b');
    expect(out.headers.get('location')).toBe('/?login=failed');
    expect(f).not.toHaveBeenCalled();
  });
  it('signs in without linking', async () => {
    const { f, out } = await back('google-callback', 'a', `teum_state=a; ${await signedIn()}`);
    expect(out.headers.get('location')).toBe('/?login=done');
    expect(calls(f, 'merge_accounts')).toHaveLength(0);
  });
  it('links when that was asked', async () => {
    const { f, out } = await back('callback', 'a.link', `teum_state=a.link; ${await signedIn()}`);
    expect(out.headers.get('location')).toBe('/?login=linked');
    expect(calls(f, 'merge_accounts')).toHaveLength(1);
  });
});

describe('a Kakao or Google user without a user name', () => {
  const all = { ...env, GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' };
  const waiting = async (over: Partial<Joining> = {}) => `teum_join=${await sealJoining({ p: 'kakao', i: '7', n: '희문', exp: 4e9, ...over }, 'secret')}`;
  const writes = (f: ReturnType<typeof fake>) => f.mock.calls.filter(([u, i]) => u.includes('supabase') && i?.method && i.method !== 'GET').map(([u]) => u);
  const me = async (cookies: string) => (await (await handleAuth(req('/api/auth/me', { headers: { cookie: cookies } }), env, fake() as never)).json()) as { user: unknown; joining?: unknown };
  const join = async (action: string, social: { known: boolean; named: boolean }, cookies: string, body: object = { join: true }) => {
    const f = fake([{ account_id: account, secret: await hashPassword('long-enough', 1000) }], true, social);
    return { f, out: await handleAuth(post(`/api/auth/${action}`, { username: 'heemun', password: 'long-enough', ...body }, { cookie: cookies }), env, f as never) };
  };
  const added = (f: ReturnType<typeof fake>) => calls(f, '/identities').filter(([, i]) => i?.method === 'POST').map(([, i]) => JSON.parse(i!.body as string).account_id);

  it.each([[false], [true]])('is sent to make one, with nothing stored and nobody signed in (known before: %s)', async (known) => {
    const f = fake([], true, { known, named: false });
    const out = await handleAuth(req('/api/auth/callback?code=c&state=a', { headers: { cookie: 'teum_state=a' } }), all, f as never);
    expect(out.headers.get('location')).toBe('/?login=join');
    expect(out.headers.getSetCookie().find((c) => c.startsWith('teum_session='))).toMatch(/^teum_session=;/);
    expect(writes(f)).toEqual([]);
    const kept = out.headers.getSetCookie().find((c) => c.startsWith('teum_join='))!;
    expect(kept).toContain('HttpOnly');
    expect(await me(kept.split(';')[0]!)).toMatchObject({ user: null, joining: { provider: 'kakao' } });
  });
  it('gets the new user name on its own account, and is signed in', async () => {
    const { f, out } = await join('signup', { known: true, named: false }, await waiting());
    expect(out.status).toBe(200);
    expect(JSON.parse(calls(f, 'ensure_identity')[0]![1]!.body as string)).toEqual({ p_provider: 'kakao', p_id: '7' });
    expect(added(f)).toEqual([other]);
    const [session, cleared] = out.headers.getSetCookie();
    expect(await openSession(session!.slice('teum_session='.length).split(';')[0]!, 'secret')).toMatchObject({ a: other, n: 'heemun' });
    expect(cleared).toMatch(/^teum_join=;/);
  });
  it('can be connected to a user name there already is', async () => {
    const { f, out } = await join('password', { known: true, named: false }, await waiting());
    expect(out.status).toBe(200);
    expect(JSON.parse(calls(f, 'merge_accounts')[0]![1]!.body as string)).toEqual({ keep: account, gone: other });
  });
  it('is not connected unless that was asked', async () => {
    const { f, out } = await join('signup', { known: true, named: false }, await waiting(), {});
    expect([out.status, calls(f, 'ensure_identity').length, added(f)]).toEqual([200, 0, [account]]);
  });
  it('is not connected twice', async () => {
    for (const action of ['signup', 'password']) {
      const { f, out } = await join(action, { known: true, named: true }, await waiting());
      expect([out.status, added(f), calls(f, 'merge_accounts').length]).toEqual([409, [], 0]);
    }
  });
  it('needs its own cookie, still valid', async () => {
    const session = (await signedIn()).replace('teum_session', 'teum_join');
    for (const c of ['', session, await waiting({ exp: 100 })]) {
      const { f, out } = await join('signup', { known: false, named: false }, c);
      expect([out.status, writes(f)]).toEqual([401, []]);
    }
    expect(await openSession((await waiting()).slice('teum_join='.length), 'secret')).toBeNull();
  });
  it('is forgotten when cancelled', async () => {
    const out = await handleAuth(post('/api/auth/logout', {}, { cookie: await waiting() }), env, fake() as never);
    expect(out.headers.getSetCookie().some((c) => c.startsWith('teum_join=;'))).toBe(true);
  });
});

describe('saved routes', () => {
  it('needs a session and the same origin', async () => {
    expect((await handleSaved(req('/api/saved'), env)).status).toBe(401);
    expect((await handleSaved(new Request('https://teum.test/api/saved'), env)).status).toBe(403);
  });
  it('stores only the typed words, place ids and stay, for the signed-in account', async () => {
    const f = fake();
    const places = [{ q: '서울역', id: 'kakao:1', name: 'x', position: [1, 2] }, { current: true, stay: 600 }];
    const out = await handleSaved(post('/api/saved', { name: '등교', places }, { cookie: await signedIn() }), env, f as never);
    expect(out.status).toBe(200);
    expect(JSON.parse(f.mock.calls.at(-1)![1]!.body as string)).toEqual({ account_id: account, name: '등교', places: [{ q: '서울역', id: 'kakao:1' }, { current: true, stay: 600 }], preference: 'comfort' });
  });
  it('deletes only the account’s own row', async () => {
    const f = fake();
    await handleSaved(req(`/api/saved?id=${'a'.repeat(36)}`, { method: 'DELETE', headers: { cookie: await signedIn() } }), env, f as never);
    expect(f.mock.calls.at(-1)![0]).toContain(`account_id=eq.${account}&id=eq.`);
  });
});

describe('email', () => {
  const on = { ...env, RESEND_API_KEY: 'r' };
  const send = async (path: string, body: unknown, headers: Record<string, string> = {}, f = fake()) =>
    ({ f, out: await handleAuth(post(`/api/auth/${path}`, body, headers), on, f as never) });

  it('answers a known and an unknown address alike, and mails only the known one', async () => {
    const a = await send('forgot', { email: 'known@x.com' });
    const b = await send('forgot', { email: 'nobody@x.com' });
    expect(await a.out.text()).toBe(await b.out.text());
    expect(calls(b.f, 'api.resend.com')).toHaveLength(0);
    const mail = JSON.parse(calls(a.f, 'api.resend.com')[0]![1]!.body as string);
    expect(mail.text).toContain('https://teum.m0on1115.com/#reset=');
    // The database gets a hash of the token, not the token.
    const token = mail.text.match(/#reset=([\w-]{43})/)[1];
    expect(calls(a.f, '/email_tokens')[0]![1]!.body as string).not.toContain(token);
  });
  it('refuses a used or expired link, and a short password before using the link', async () => {
    const token = 'a'.repeat(43);
    expect((await send('reset', { token, password: 'long-enough' })).out.status).toBe(400);
    const short = await send('reset', { token, password: 'short' });
    expect(calls(short.f, 'reset_password')).toHaveLength(0);
  });
  it('needs the password to change the address', async () => {
    const f = fake([{ account_id: account, secret: await hashPassword('right-password', 1000) }]);
    const { out } = await send('email', { username: 'name', password: 'wrong-password', email: 'me@x.com' }, { cookie: await signedIn() }, f);
    expect(out.status).toBe(401);
    expect(calls(f, 'api.resend.com')).toHaveLength(0);
  });
  it('stops the links sent to an earlier address once another is mailed', async () => {
    const f = fake([{ account_id: account, secret: await hashPassword('right-password', 1000) }]);
    const { out } = await send('email', { username: 'name', password: 'right-password', email: 'New+1@x.com' }, { cookie: await signedIn() }, f);
    expect(out.status).toBe(200);
    // The link confirms by itself, on a page of its own.
    expect(JSON.parse(calls(f, 'api.resend.com')[0]![1]!.body as string).text).toMatch(/teum\.m0on1115\.com\/verify\.html#[\w-]{43}\n/);
    const gone = calls(f, 'email_tokens?').filter(([, init]) => init?.method === 'DELETE');
    expect(gone.map(([u]) => u.split('?')[1])).toEqual(['purpose=eq.verify&username=eq.name&email=neq.new%2B1%40x.com']);
  });
  it('forgets a link that could not be mailed, and keeps the one before', async () => {
    const base = fake([{ account_id: account, secret: await hashPassword('right-password', 1000) }]);
    const f = vi.fn(async (u: string, init?: RequestInit) => (u.includes('api.resend.com') ? res({}, 500) : base(u, init))) as unknown as ReturnType<typeof fake>;
    const { out } = await send('email', { username: 'name', password: 'right-password', email: 'new@x.com' }, { cookie: await signedIn() }, f);
    expect(out.status).toBe(429);
    const made = JSON.parse(calls(f, '/email_tokens')[0]![1]!.body as string) as { hash: string };
    expect(calls(f, 'email_tokens?').filter(([, init]) => init?.method === 'DELETE').map(([u]) => u.split('?')[1])).toEqual([`hash=eq.${made.hash}`]);
  });
  it('ignores a session made before a password reset', async () => {
    const old = `teum_session=${await sealSession({ a: account, n: 'me', exp: 4e9, v: 3 }, 'secret')}`;
    const { f, out } = await send('password', { username: 'name', password: 'right-password', link: true }, { cookie: old });
    expect(out.status).toBe(401);
    const back = await handleAuth(req('/api/auth/callback?code=c&state=a.link', { headers: { cookie: `teum_state=a.link; ${old}` } }), env, f as never);
    expect(back.headers.get('location')).toBe('/?login=relogin');
    expect(calls(f, 'merge_accounts')).toHaveLength(0);
  });
});

describe('me', () => {
  it('does not call a database failure signed out', async () => {
    const down = (async () => res({}, 500)) as never;
    expect((await handleAuth(req('/api/auth/me', { headers: { cookie: await signedIn() } }), env, down)).status).toBe(502);
    expect((await handleAuth(req('/api/auth/me'), env, down)).status).toBe(200);
  });
  it('shows an address still waiting to be confirmed', async () => {
    const out = await handleAuth(req('/api/auth/me', { headers: { cookie: await signedIn() } }), env, fake() as never);
    expect((await out.json() as { user: { local: unknown[] } }).user.local).toEqual([{ username: 'name', email: null, pending: 'wait@x.com' }]);
  });
});
