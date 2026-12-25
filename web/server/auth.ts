/**
 * Kakao login and saved routes. Only the Kakao member number is stored with a route; the nickname
 * stays in the signed session cookie, and Kakao tokens are dropped right after sign-in. A saved
 * place is the text the user typed and Kakao's place id: Kakao does not allow keeping its search
 * results, and ODsay does not allow keeping routes, so both are looked up again when opened.
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import type { StoreEnv } from './store.js';

export interface AuthEnv extends ProxyEnv, StoreEnv {
  KAKAO_REST_API_KEY?: string;
  KAKAO_CLIENT_SECRET?: string;
}

const SESSION = 'teum_session';
const STATE = 'teum_state';
const MONTH_S = 30 * 24 * 3600;
export const MAX_SAVED = 20;

const settings = (env: AuthEnv) => {
  const kakao = env.KAKAO_REST_API_KEY?.trim();
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return kakao && secret && url && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ? { kakao, url, secret, clientSecret: env.KAKAO_CLIENT_SECRET?.trim() } : null;
};

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encoder = new TextEncoder();
// The signing key is derived from the database secret, so there is no extra setting to manage.
const hmacKey = (secret: string) => crypto.subtle.importKey('raw', encoder.encode(`teum-session:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

interface Session { u: number; n: string; exp: number }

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
    return Number.isSafeInteger(s.u) && s.exp * 1000 > now ? s : null;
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

export async function handleAuth(request: Request, env: AuthEnv, f: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.split('/').pop();
  const s = settings(env);
  const redirectUri = `${url.origin}/api/auth/callback`;

  if (action === 'me' && request.method === 'GET') {
    if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
    const session = s && (await openSession(cookie(request, SESSION), s.secret));
    return json({ configured: !!s, user: session ? { name: session.n } : null });
  }
  if (action === 'logout' && request.method === 'POST') {
    if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
    const res = json({ ok: true });
    res.headers.append('Set-Cookie', setCookie(SESSION, '', 0));
    return res;
  }
  if (request.method !== 'GET') return json({ error: 'method' }, 405);
  if (!s) return redirect('/?login=unavailable');

  if (action === 'login') {
    const state = crypto.randomUUID();
    const q = new URLSearchParams({ response_type: 'code', client_id: s.kakao, redirect_uri: redirectUri, state });
    return redirect(`https://kauth.kakao.com/oauth/authorize?${q}`, setCookie(STATE, state, 600));
  }
  if (action === 'callback') {
    const done = (result: string, ...cookies: string[]) => redirect(`/?login=${result}`, setCookie(STATE, '', 0), ...cookies);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!code || !state || state !== cookie(request, STATE)) return done('failed');
    try {
      const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: s.kakao, redirect_uri: redirectUri, code });
      if (s.clientSecret) form.set('client_secret', s.clientSecret);
      const token = (await (
        await f('https://kauth.kakao.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form, signal: AbortSignal.timeout(8000) })
      ).json()) as { access_token?: string };
      if (!token.access_token) return done('failed');
      const me = (await (await f('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(8000) })).json()) as {
        id?: number;
        properties?: { nickname?: string };
        kakao_account?: { profile?: { nickname?: string } };
      };
      if (!Number.isSafeInteger(me.id)) return done('failed');
      const name = (me.kakao_account?.profile?.nickname ?? me.properties?.nickname ?? '카카오 사용자').slice(0, 30);
      const sealed = await sealSession({ u: me.id!, n: name, exp: Math.floor(Date.now() / 1000) + MONTH_S }, s.secret);
      return done('done', setCookie(SESSION, sealed, MONTH_S));
    } catch {
      return done('failed');
    }
  }
  return json({ error: 'not-found' }, 404);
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

/** GET lists, POST saves, DELETE `?id=` removes one and `?all=1` removes everything and signs out. */
export async function handleSaved(request: Request, env: AuthEnv, f: typeof fetch = fetch): Promise<Response> {
  if (!['GET', 'POST', 'DELETE'].includes(request.method)) return json({ error: 'method' }, 405);
  if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
  const s = settings(env);
  if (!s) return json({ error: 'server-missing-key' }, 500);
  const session = await openSession(cookie(request, SESSION), s.secret);
  if (!session) return json({ error: 'login-required' }, 401);

  const table = `${s.url}/rest/v1/saved_routes`;
  const mine = `user_id=eq.${session.u}`;
  const call = (query: string, init: RequestInit = {}) =>
    f(`${table}?${query}`, {
      ...init,
      headers: { apikey: s.secret, Authorization: `Bearer ${s.secret}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      signal: AbortSignal.timeout(5000),
    });
  try {
    if (request.method === 'GET') {
      const res = await call(`${mine}&select=id,name,places,preference&order=created_at.desc&limit=${MAX_SAVED}`);
      return res.ok ? json({ routes: await res.json() }) : json({ error: 'database' }, 502);
    }
    if (request.method === 'DELETE') {
      const q = new URL(request.url).searchParams;
      const id = q.get('id') ?? '';
      const all = q.get('all') === '1';
      if (!all && !/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad-id' }, 400);
      const res = await call(all ? mine : `${mine}&id=eq.${id}`, { method: 'DELETE' });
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
    const res = await call('', { method: 'POST', body: JSON.stringify({ user_id: session.u, name, places, preference: body!.preference === 'fast' ? 'fast' : 'comfort' }) });
    return res.ok ? json({ ok: true }) : json({ error: 'database' }, 502);
  } catch {
    return json({ error: 'database' }, 502);
  }
}
