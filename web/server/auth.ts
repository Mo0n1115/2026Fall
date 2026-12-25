/**
 * Sign-in (Kakao, Google, or a user name with a password) and saved routes. An account can have
 * several ways in; another one is added only by signing in with it while already signed in, never by
 * matching an e-mail or a name. No e-mail or profile is stored; the display name stays in the signed
 * session cookie and provider tokens are dropped right after sign-in. A saved place is the text the
 * user typed and Kakao's place id: Kakao does not allow keeping its search results, and ODsay does
 * not allow keeping routes, so both are looked up again when opened.
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import { checkPassword, hashPassword } from './password.js';
import type { StoreEnv } from './store.js';

export interface AuthEnv extends ProxyEnv, StoreEnv {
  KAKAO_REST_API_KEY?: string;
  KAKAO_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const SESSION = 'teum_session';
const STATE = 'teum_state';
const MONTH_S = 30 * 24 * 3600;
export const MAX_SAVED = 20;

const settings = (env: AuthEnv) => {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret || !url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) return null;
  const kakao = env.KAKAO_REST_API_KEY?.trim();
  const google = env.GOOGLE_CLIENT_ID?.trim();
  const googleSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return {
    url,
    secret,
    kakao: kakao ? { id: kakao, secret: env.KAKAO_CLIENT_SECRET?.trim() } : null,
    google: google && googleSecret ? { id: google, secret: googleSecret } : null,
  };
};
type Settings = NonNullable<ReturnType<typeof settings>>;
type Provider = 'kakao' | 'google';

const db = (s: Settings, f: typeof fetch) => (path: string, init: RequestInit = {}) =>
  f(`${s.url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: s.secret, Authorization: `Bearer ${s.secret}`, 'Content-Type': 'application/json', Prefer: 'return=minimal', ...init.headers },
    signal: AbortSignal.timeout(5000),
  });
type Db = ReturnType<typeof db>;

async function rows<T>(call: Db, path: string, init?: RequestInit): Promise<T[]> {
  const res = await call(path, init);
  if (!res.ok) throw new Error(`database ${res.status}`);
  return (await res.json()) as T[];
}
const rpc = async (call: Db, name: string, args: object): Promise<unknown> => {
  const res = await call(`rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`database ${res.status}`);
  return res.status === 204 ? null : res.json();
};

/** The account's ways in; empty when the account no longer exists (merged or deleted). */
const providersOf = async (call: Db, account: string) =>
  (await rows<{ provider: string; provider_id: string }>(call, `identities?account_id=eq.${account}&select=provider,provider_id`));

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encoder = new TextEncoder();
// The signing key is derived from the database secret, so there is no extra setting to manage.
const hmacKey = (secret: string) => crypto.subtle.importKey('raw', encoder.encode(`teum-session:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

interface Session { a: string; n: string; exp: number }

export async function sealSession(session: Session, secret: string): Promise<string> {
  const body = b64(encoder.encode(JSON.stringify(session)));
  return `${body}.${b64(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(body))))}`;
}

export async function openSession(token: string, secret: string, now = Date.now()): Promise<Session | null> {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64(mac), encoder.encode(body)))) return null;
    const s = JSON.parse(new TextDecoder().decode(unb64(body))) as Session;
    return typeof s.a === 'string' && /^[0-9a-f-]{36}$/.test(s.a) && s.exp * 1000 > now ? s : null;
  } catch {
    return null;
  }
}

const cookie = (request: Request, name: string) =>
  (request.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
const setCookie = (name: string, value: string, maxAge: number) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const redirect = (to: string, ...cookies: string[]) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};

const signedIn = async (account: string, name: string, secret: string) =>
  setCookie(SESSION, await sealSession({ a: account, n: name.slice(0, 30), exp: Math.floor(Date.now() / 1000) + MONTH_S }, secret), MONTH_S);

/** Asks the provider who signed in: a stable id and a display name. */
async function whoIs(provider: Provider, s: Settings, code: string, redirectUri: string, f: typeof fetch): Promise<{ id: string; name: string } | null> {
  const app = s[provider]!;
  const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: app.id, redirect_uri: redirectUri, code });
  if (app.secret) form.set('client_secret', app.secret);
  const tokenUrl = provider === 'kakao' ? 'https://kauth.kakao.com/oauth/token' : 'https://oauth2.googleapis.com/token';
  const token = (await (
    await f(tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form, signal: AbortSignal.timeout(8000) })
  ).json()) as { access_token?: string };
  if (!token.access_token) return null;
  const meUrl = provider === 'kakao' ? 'https://kapi.kakao.com/v2/user/me' : 'https://openidconnect.googleapis.com/v1/userinfo';
  const me = (await (await f(meUrl, { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(8000) })).json()) as {
    id?: number;
    properties?: { nickname?: string };
    kakao_account?: { profile?: { nickname?: string } };
    sub?: string;
    name?: string;
  };
  if (provider === 'google') return me.sub && /^\d{1,64}$/.test(me.sub) ? { id: me.sub, name: me.name ?? 'Google 사용자' } : null;
  return Number.isSafeInteger(me.id) ? { id: String(me.id), name: me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? '카카오 사용자' } : null;
}

/** `/api/auth/login` and `callback` are Kakao's (already registered there); Google has its own two. */
const OAUTH: Record<string, { provider: Provider; step: 'start' | 'back' }> = {
  login: { provider: 'kakao', step: 'start' },
  callback: { provider: 'kakao', step: 'back' },
  google: { provider: 'google', step: 'start' },
  'google-callback': { provider: 'google', step: 'back' },
};

export async function handleAuth(request: Request, env: AuthEnv, f: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.split('/').pop() ?? '';
  const s = settings(env);
  const session = s && (await openSession(cookie(request, SESSION), s.secret));

  if (action === 'me' && request.method === 'GET') {
    if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
    const methods = { kakao: !!s?.kakao, google: !!s?.google, password: !!s };
    try {
      const list = session ? await providersOf(db(s!, f), session.a) : [];
      const user = list.length ? { name: session!.n, providers: [...new Set(list.map((i) => i.provider))] } : null;
      return json({ configured: !!s, methods, user });
    } catch {
      return json({ configured: !!s, methods, user: null });
    }
  }
  if (action === 'logout' || action === 'signup' || action === 'password') {
    if (request.method !== 'POST') return json({ error: 'method' }, 405);
    if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
    if (action === 'logout') {
      const res = json({ ok: true });
      res.headers.append('Set-Cookie', setCookie(SESSION, '', 0));
      return res;
    }
    if (!s) return json({ error: 'server-missing-key' }, 500);
    return passwordAction(action, request, s, session, db(s, f));
  }

  const oauth = OAUTH[action];
  if (!oauth) return json({ error: 'not-found' }, 404);
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  const app = s?.[oauth.provider];
  if (!s || !app) return redirect('/?login=unavailable');
  const redirectUri = `${url.origin}/api/auth/${oauth.provider === 'kakao' ? 'callback' : 'google-callback'}`;

  if (oauth.step === 'start') {
    // `?link=1` adds this way of signing in to the account already signed in.
    const site = request.headers.get('sec-fetch-site');
    const link = url.searchParams.get('link') === '1';
    // Linking that cannot be honoured must not turn into a sign-in to another account.
    if (link && !(session && (site === 'same-origin' || site === 'none'))) return redirect('/?login=relogin');
    const state = `${crypto.randomUUID()}${link ? '.link' : ''}`;
    const q = new URLSearchParams({ response_type: 'code', client_id: app.id, redirect_uri: redirectUri, state });
    if (oauth.provider === 'google') q.set('scope', 'openid profile');
    const authorize = oauth.provider === 'kakao' ? 'https://kauth.kakao.com/oauth/authorize' : 'https://accounts.google.com/o/oauth2/v2/auth';
    return redirect(`${authorize}?${q}`, setCookie(STATE, state, 600));
  }

  const done = (result: string, ...cookies: string[]) => redirect(`/?login=${result}`, setCookie(STATE, '', 0), ...cookies);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== cookie(request, STATE)) return done('failed');
  try {
    const who = await whoIs(oauth.provider, s, code, redirectUri, f);
    if (!who) return done('failed');
    const call = db(s, f);
    const account = (await rpc(call, 'ensure_identity', { p_provider: oauth.provider, p_id: who.id })) as string;
    if (state.endsWith('.link')) {
      if (!session) return done('failed');
      await rpc(call, 'merge_accounts', { keep: session.a, gone: account });
      return done('linked');
    }
    return done('done', await signedIn(account, who.name, s.secret));
  } catch {
    return done('failed');
  }
}

/**
 * `signup` makes a user name and password: a new account, or one more way into the signed-in one.
 * `password` signs in with them, or with `link` moves that account into the signed-in one.
 */
async function passwordAction(action: 'signup' | 'password', request: Request, s: Settings, session: Session | null, call: Db): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown; link?: unknown } | null;
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const link = body?.link === true;
  if (!/^[a-z0-9_]{4,20}$/.test(username)) return json({ error: 'bad-username' }, 400);
  if (password.length < 8 || password.length > 128) return json({ error: 'bad-password' }, 400);
  if (link && !session) return json({ error: 'login-required' }, 401);
  try {
    let account: string;
    if (action === 'signup') {
      if ((await rows(call, `identities?provider=eq.local&provider_id=eq.${username}&select=account_id`)).length) return json({ error: 'taken' }, 409);
      if (link) {
        if (!(await providersOf(call, session!.a)).length) return json({ error: 'login-required' }, 401);
        account = session!.a;
      } else {
        account = (await rows<{ id: string }>(call, 'accounts', { method: 'POST', body: '{}', headers: { Prefer: 'return=representation' } }))[0]!.id;
      }
      const res = await call('identities', { method: 'POST', body: JSON.stringify({ provider: 'local', provider_id: username, account_id: account, secret: await hashPassword(password) }) });
      if (!res.ok) {
        if (!link) await call(`accounts?id=eq.${account}`, { method: 'DELETE' });
        return res.status === 409 ? json({ error: 'taken' }, 409) : json({ error: 'database' }, 502);
      }
    } else {
      const found = (await rpc(call, 'claim_attempt', { p_name: username })) as { account_id: string; secret: string }[];
      // Unknown name, locked and wrong password all answer alike.
      if (!found[0] || !(await checkPassword(password, found[0].secret))) return json({ error: 'wrong-login' }, 401);
      account = found[0].account_id;
      await call(`identities?provider=eq.local&provider_id=eq.${username}`, { method: 'PATCH', body: JSON.stringify({ attempts: 0, locked_until: null }) });
      if (link) await rpc(call, 'merge_accounts', { keep: session!.a, gone: account });
    }
    const out = json({ ok: true });
    if (!link) out.headers.append('Set-Cookie', await signedIn(account, username, s.secret));
    return out;
  } catch {
    return json({ error: 'database' }, 502);
  }
}

type SavedPlace = ({ q: string; id: string } | { current: true }) & { stay?: number };

/** Only the listed fields are copied, so nothing else (names, coordinates) can be stored. */
function savedPlace(p: unknown): SavedPlace | null {
  const o = (p ?? {}) as { q?: unknown; id?: unknown; current?: unknown; stay?: unknown };
  // Seconds at a waypoint, at most a day.
  const stay = typeof o.stay === 'number' && Number.isInteger(o.stay) && o.stay > 0 && o.stay <= 86_400 ? { stay: o.stay } : {};
  if (o.current === true) return { current: true, ...stay };
  return typeof o.q === 'string' && o.q.trim() && o.q.length <= 40 && typeof o.id === 'string' && /^(kakao:\d{1,20}|[a-z0-9_-]{1,30})$/.test(o.id) ? { q: o.q, id: o.id, ...stay } : null;
}

/** GET lists, POST saves, DELETE `?id=` removes one and `?all=1` removes the account with everything and signs out. */
export async function handleSaved(request: Request, env: AuthEnv, f: typeof fetch = fetch): Promise<Response> {
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const s = settings(env);
  if (!s) return json({ error: 'server-missing-key' }, 500);
  const session = await openSession(cookie(request, SESSION), s.secret);
  if (!session) return json({ error: 'login-required' }, 401);

  const base = db(s, f);
  const call = (query: string, init?: RequestInit) => base(`saved_routes?${query}`, init);
  const mine = `account_id=eq.${session.a}`;
  try {
    // The account may have been merged into another or deleted since this cookie was made.
    if (!(await providersOf(base, session.a)).length) return json({ error: 'login-required' }, 401);
    if (request.method === 'GET') {
      const res = await call(`${mine}&select=id,name,places,preference&order=created_at.desc&limit=${MAX_SAVED}`);
      return res.ok ? json({ routes: await res.json() }) : json({ error: 'database' }, 502);
    }
    if (request.method === 'DELETE') {
      const q = new URL(request.url).searchParams;
      const id = q.get('id') ?? '';
      const all = q.get('all') === '1';
      if (!all && !/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad-id' }, 400);
      // Deleting the account takes its sign-ins and routes with it.
      const res = all ? await base(`accounts?id=eq.${session.a}`, { method: 'DELETE' }) : await call(`${mine}&id=eq.${id}`, { method: 'DELETE' });
      if (!res.ok) return json({ error: 'database' }, 502);
      const out = json({ ok: true });
      if (all) out.headers.append('Set-Cookie', setCookie(SESSION, '', 0));
      return out;
    }
    const body = (await request.json().catch(() => null)) as { name?: unknown; places?: unknown; preference?: unknown } | null;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 40) : '';
    const list = Array.isArray(body?.places) ? body.places : [];
    const places = list.map(savedPlace);
    if (!name || list.length < 2 || list.length > 4 || places.includes(null)) return json({ error: 'bad-route' }, 400);
    const count = await call(`${mine}&select=id&limit=${MAX_SAVED}`);
    if (!count.ok) return json({ error: 'database' }, 502);
    if (((await count.json()) as unknown[]).length >= MAX_SAVED) return json({ error: 'full' }, 409);
    const res = await call('', { method: 'POST', body: JSON.stringify({ account_id: session.a, name, places, preference: body!.preference === 'fast' ? 'fast' : 'comfort' }) });
    return res.ok ? json({ ok: true }) : json({ error: 'database' }, 502);
  } catch {
    return json({ error: 'database' }, 502);
  }
}
