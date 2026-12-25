/**
 * Sign-in and saved routes. Every account has a user name with a password; Kakao and Google can be
 * connected to it and then sign in too. A Kakao or Google user without a user name is not signed in
 * but kept in a short-lived cookie until one is made, or an existing one is signed in to, on the
 * screen that follows. Nothing is ever connected by matching an e-mail or a name. No profile is stored, and an e-mail only if a password user adds one to recover the password; the display name stays in the signed
 * session cookie and provider tokens are dropped right after sign-in. A saved place is the text the
 * user typed and Kakao's place id: Kakao does not allow keeping its search results, and ODsay does
 * not allow keeping routes, so both are looked up again when opened.
 */
import { isAllowedCaller, json, type ProxyEnv } from './odsayProxy.js';
import { cleanEmail, mailHtml, sendMail, SITE, type MailEnv } from './mail.js';
import { checkPassword, hashPassword } from './password.js';
import type { StoreEnv } from './store.js';

export interface AuthEnv extends ProxyEnv, StoreEnv, MailEnv {
  KAKAO_REST_API_KEY?: string;
  KAKAO_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const SESSION = 'teum_session';
const STATE = 'teum_state';
const JOIN = 'teum_join';
const JOIN_S = 15 * 60;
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

interface Identity {
  provider: string;
  provider_id: string;
  email: string | null;
}

/**
 * The account's ways in; empty when the session no longer counts: the account is gone (merged or
 * deleted) or its password was reset after the cookie was made. Every use of a session goes here.
 */
async function liveIdentities(call: Db, session: Session): Promise<Identity[]> {
  const list = await rows<Identity & { accounts: { session_version: number } }>(
    call,
    `identities?account_id=eq.${session.a}&select=provider,provider_id,email,accounts(session_version)`,
  );
  return list.every((i) => i.accounts.session_version === (session.v ?? 0)) ? list : [];
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encoder = new TextEncoder();
// The signing key is derived from the database secret, so there is no extra setting to manage.
// Each kind of cookie has its own key, so one never passes for the other.
const hmacKey = (secret: string, kind = 'session') => crypto.subtle.importKey('raw', encoder.encode(`teum-${kind}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

interface Session { a: string; n: string; exp: number; v?: number }

/** A Kakao or Google user (`p`, `i`) called `n` who has signed in there but has no user name here yet. */
export interface Joining { p: Provider; i: string; n: string; exp: number }

async function seal(value: object, secret: string, kind?: string): Promise<string> {
  const body = b64(encoder.encode(JSON.stringify(value)));
  return `${body}.${b64(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, kind), encoder.encode(body))))}`;
}
async function unseal<T extends { exp: number }>(token: string, secret: string, now: number, kind?: string): Promise<T | null> {
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, kind), unb64(mac), encoder.encode(body)))) return null;
    const value = JSON.parse(new TextDecoder().decode(unb64(body))) as T;
    return value.exp * 1000 > now ? value : null;
  } catch {
    return null;
  }
}

export const sealSession = (session: Session, secret: string) => seal(session, secret);
export async function openSession(token: string, secret: string, now = Date.now()): Promise<Session | null> {
  const s = await unseal<Session>(token, secret, now);
  return s && typeof s.a === 'string' && /^[0-9a-f-]{36}$/.test(s.a) ? s : null;
}
export const sealJoining = (joining: Joining, secret: string) => seal(joining, secret, 'join');
const openJoining = (token: string, secret: string) => unseal<Joining>(token, secret, Date.now(), 'join');

const cookie = (request: Request, name: string) =>
  (request.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
const setCookie = (name: string, value: string, maxAge: number) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
const redirect = (to: string, ...cookies: string[]) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};

const signedIn = async (call: Db, account: string, name: string, secret: string) => {
  const [row] = await rows<{ session_version: number }>(call, `accounts?id=eq.${account}&select=session_version`);
  return setCookie(SESSION, await sealSession({ a: account, n: name.slice(0, 30), exp: Math.floor(Date.now() / 1000) + MONTH_S, v: row?.session_version ?? 0 }, secret), MONTH_S);
};

const accountOf = async (call: Db, provider: Provider, id: string) =>
  (await rows<{ account_id: string }>(call, `identities?provider=eq.${provider}&provider_id=eq.${id}&select=account_id`))[0]?.account_id ?? null;
const hasUsername = async (call: Db, account: string) => (await rows(call, `identities?account_id=eq.${account}&provider=eq.local&select=provider_id&limit=1`)).length > 0;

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

/** `later` keeps work running after the answer, so how long it takes tells the caller nothing. */
export async function handleAuth(request: Request, env: AuthEnv, f: typeof fetch = fetch, later?: (work: Promise<unknown>) => void): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.split('/').pop() ?? '';
  const s = settings(env);
  const session = s && (await openSession(cookie(request, SESSION), s.secret));
  const joining = s && (await openJoining(cookie(request, JOIN), s.secret));

  if (action === 'me' && request.method === 'GET') {
    if (!isAllowedCaller(request, env)) return json({ error: 'origin-not-allowed' }, 403);
    const methods = { kakao: !!s?.kakao, google: !!s?.google, password: !!s, email: !!s && !!env.RESEND_API_KEY?.trim() };
    const waiting = joining ? { joining: { provider: joining.p, name: joining.n } } : {};
    try {
      const list = session ? await liveIdentities(db(s!, f), session) : [];
      // An address still waiting for its link to be pressed is shown too, so it does not look lost.
      const local = await Promise.all(
        list
          .filter((i) => i.provider === 'local')
          .map(async (i) => {
            const [unconfirmed] = await rows<{ email: string }>(db(s!, f), `email_tokens?purpose=eq.verify&username=eq.${i.provider_id}&expires_at=gt.now&select=email&order=expires_at.desc&limit=1`);
            return { username: i.provider_id, email: i.email, pending: unconfirmed?.email ?? null };
          }),
      );
      const user = list.length ? { name: session!.n, providers: [...new Set(list.map((i) => i.provider))], local } : null;
      return json({ configured: !!s, methods, user, ...waiting });
    } catch {
      // Not "signed out": the session may well be good.
      return json({ error: 'database' }, 502);
    }
  }
  if (action === 'logout' || POSTS.includes(action)) {
    if (request.method !== 'POST') return json({ error: 'method' }, 405);
    if (!isAllowedCaller(request, env, false)) return json({ error: 'origin-not-allowed' }, 403);
    if (action === 'logout') {
      const res = json({ ok: true });
      res.headers.append('Set-Cookie', setCookie(SESSION, '', 0));
      res.headers.append('Set-Cookie', setCookie(JOIN, '', 0));
      return res;
    }
    if (!s) return json({ error: 'server-missing-key' }, 500);
    const call = db(s, f);
    if (action === 'signup' || action === 'password') return passwordAction(action, request, env, s, session, joining, call, f);
    if (!env.RESEND_API_KEY?.trim()) return json({ error: 'mail-off' }, 503);
    return mailAction(action, request, env, session, call, f, later);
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
    if (state.endsWith('.link')) {
      if (!session || !(await liveIdentities(call, session)).length) return done('relogin');
      const account = (await rpc(call, 'ensure_identity', { p_provider: oauth.provider, p_id: who.id })) as string;
      await rpc(call, 'merge_accounts', { keep: session.a, gone: account });
      return done('linked');
    }
    const account = await accountOf(call, oauth.provider, who.id);
    if (account && (await hasUsername(call, account))) return done('done', await signedIn(call, account, who.name, s.secret), setCookie(JOIN, '', 0));
    // No user name yet: nothing is stored and nobody is signed in until there is one.
    const token = await sealJoining({ p: oauth.provider, i: who.id, n: who.name.slice(0, 30), exp: Math.floor(Date.now() / 1000) + JOIN_S }, s.secret);
    return done('join', setCookie(JOIN, token, JOIN_S), setCookie(SESSION, '', 0));
  } catch {
    return done('failed');
  }
}

/**
 * `signup` makes a user name and password: a new account, or one more way into the signed-in one.
 * `password` signs in with them, or with `link` moves that account into the signed-in one.
 * With `join` either one also connects the Kakao or Google user waiting in the cookie. It has to be
 * asked for: a cookie someone left on a shared device must not attach them to the next person's account.
 */
async function passwordAction(action: string, request: Request, env: AuthEnv, s: Settings, session: Session | null, joining: Joining | null, call: Db, f: typeof fetch): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown; link?: unknown; join?: unknown; email?: unknown } | null;
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const join = body?.join === true;
  const link = !join && body?.link === true;
  if (!/^[a-z0-9_]{4,20}$/.test(username)) return json({ error: 'bad-username' }, 400);
  if (password.length < 8 || password.length > 128) return json({ error: 'bad-password' }, 400);
  const email = action === 'signup' && body?.email ? cleanEmail(body.email) : null;
  if (action === 'signup' && body?.email && !email) return json({ error: 'bad-email' }, 400);
  if (link && !session) return json({ error: 'login-required' }, 401);
  if (join && !joining) return json({ error: 'join-expired' }, 401);
  try {
    if (link && !(await liveIdentities(call, session!)).length) return json({ error: 'login-required' }, 401);
    /** The account of the user waiting in the cookie, made if there is none; null when it has a user name by now. */
    const joined = async () => {
      const id = (await rpc(call, 'ensure_identity', { p_provider: joining!.p, p_id: joining!.i })) as string;
      return (await hasUsername(call, id)) ? null : id;
    };
    let account: string;
    if (action === 'signup') {
      if ((await rows(call, `identities?provider=eq.local&provider_id=eq.${username}&select=account_id`)).length) return json({ error: 'taken' }, 409);
      // Across everyone: 60 an hour, 300 a day. Asked before the slow hash.
      if ((await rpc(call, 'claim_signup', {})) !== true) return json({ error: 'signup-limit' }, 429);
      if (link) {
        account = session!.a;
      } else if (join) {
        // Its own account, so what a Kakao or Google user saved before user names came stays theirs.
        const own = await joined();
        if (!own) return json({ error: 'join-expired' }, 409);
        account = own;
      } else {
        account = (await rows<{ id: string }>(call, 'accounts', { method: 'POST', body: '{}', headers: { Prefer: 'return=representation' } }))[0]!.id;
      }
      const res = await call('identities', { method: 'POST', body: JSON.stringify({ provider: 'local', provider_id: username, account_id: account, secret: await hashPassword(password) }) });
      if (!res.ok) {
        if (!link && !join) await call(`accounts?id=eq.${account}`, { method: 'DELETE' });
        return res.status === 409 ? json({ error: 'taken' }, 409) : json({ error: 'database' }, 502);
      }
    } else {
      const found = (await rpc(call, 'claim_attempt', { p_name: username })) as { account_id: string; secret: string }[];
      // Unknown name, locked and wrong password all answer alike.
      if (!found[0] || !(await checkPassword(password, found[0].secret))) return json({ error: 'wrong-login' }, 401);
      account = found[0].account_id;
      await call(`identities?provider=eq.local&provider_id=eq.${username}`, { method: 'PATCH', body: JSON.stringify({ attempts: 0, locked_until: null }) });
      if (link) await rpc(call, 'merge_accounts', { keep: session!.a, gone: account });
      if (join) {
        const own = await joined();
        if (!own) return json({ error: 'join-expired' }, 409);
        await rpc(call, 'merge_accounts', { keep: account, gone: own });
      }
    }
    // The account stands even when the mail cannot be sent; the address can be added again later.
    const sent = email && env.RESEND_API_KEY?.trim() ? await mailLink(env, call, f, 'verify', username, email) : null;
    const out = json({ ok: true, ...(email ? { mail: sent ? 'sent' : 'failed' } : {}) });
    if (!link) out.headers.append('Set-Cookie', await signedIn(call, account, username, s.secret));
    out.headers.append('Set-Cookie', setCookie(JOIN, '', 0));
    return out;
  } catch {
    return json({ error: 'database' }, 502);
  }
}

const POSTS = ['signup', 'password', 'email', 'verify', 'forgot', 'reset'];

const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))), (b) => b.toString(16).padStart(2, '0')).join('');

/** Makes a one-time link good for 30 minutes and mails it; false when over the limits or not sent. */
async function mailLink(env: AuthEnv, call: Db, f: typeof fetch, purpose: 'verify' | 'reset', username: string, email: string): Promise<boolean> {
  if ((await rpc(call, 'claim_mail', { p_kind: purpose, p_to: await sha256(email) })) !== true) return false;
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await sha256(token);
  const res = await call('email_tokens', { method: 'POST', body: JSON.stringify({ hash, purpose, username, email }) });
  if (!res.ok) return false;
  // In the fragment, so the token is not sent to any server by opening the page.
  // Confirming an address needs nothing else, so it has a small page of its own that does it at once.
  const link = purpose === 'verify' ? `${SITE}/verify.html#${token}` : `${SITE}/#reset=${token}`;
  const send = async (subject: string, text: string, button: string) => {
    if (await sendMail(env, email, subject, text, mailHtml(text, link, button), f)) return true;
    // Not mailed, so nobody waits for it: the address shown stays the one before.
    await call(`email_tokens?hash=eq.${hash}`, { method: 'DELETE' }).catch(() => undefined);
    return false;
  };
  return purpose === 'verify'
    ? send('[틈] 이메일 확인', `아이디 ${username}에 이 이메일을 등록하려는 요청을 받았습니다.\n아래 링크를 누르면 바로 확인됩니다. 링크는 30분 동안 한 번만 쓸 수 있습니다.\n\n${link}\n\n요청하지 않았다면 이 메일은 무시해 주세요.`, '이메일 확인하기')
    : send('[틈] 비밀번호 재설정', `아이디: ${username}\n\n아래 링크에서 새 비밀번호를 정해 주세요. 링크는 30분 동안 한 번만 쓸 수 있습니다.\n\n${link}\n\n요청하지 않았다면 이 메일은 무시해 주세요. 비밀번호는 바뀌지 않습니다.`, '새 비밀번호 정하기');
}

/** `email` adds or changes the address, `verify` confirms it, `forgot` mails a reset link, `reset` uses it. */
async function mailAction(action: string, request: Request, env: AuthEnv, session: Session | null, call: Db, f: typeof fetch, later?: (work: Promise<unknown>) => void): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown; email?: unknown; token?: unknown } | null;
  const password = typeof body?.password === 'string' ? body.password : '';
  const token = typeof body?.token === 'string' && /^[\w-]{43}$/.test(body.token) ? body.token : '';
  try {
    if (action === 'verify') {
      const result = token ? await rpc(call, 'verify_email', { p_hash: await sha256(token) }) : 'invalid';
      return result === 'ok' ? json({ ok: true }) : json({ error: result === 'taken' ? 'email-taken' : 'bad-link' }, 400);
    }
    if (action === 'reset') {
      // Checked before the link is used up.
      if (password.length < 8 || password.length > 128) return json({ error: 'bad-password' }, 400);
      const done = token && (await rpc(call, 'reset_password', { p_hash: await sha256(token), p_secret: await hashPassword(password) })) === true;
      return done ? json({ ok: true }) : json({ error: 'bad-link' }, 400);
    }
    const email = cleanEmail(body?.email);
    if (!email) return json({ error: 'bad-email' }, 400);
    if (action === 'forgot') {
      // The same answer whether or not the address is known.
      const work = (async () => {
        const [found] = await rows<{ provider_id: string }>(call, `identities?provider=eq.local&email=eq.${encodeURIComponent(email)}&select=provider_id`);
        if (found) await mailLink(env, call, f, 'reset', found.provider_id, email);
      })().catch(() => undefined);
      if (later) later(work);
      else await work;
      return json({ ok: true });
    }
    // Changing where the password can be reset takes the password itself, not just a signed-in device.
    const username = typeof body?.username === 'string' ? body.username : '';
    const mine = session ? (await liveIdentities(call, session)).some((i) => i.provider === 'local' && i.provider_id === username) : false;
    if (!mine) return json({ error: 'login-required' }, 401);
    const [claim] = (await rpc(call, 'claim_attempt', { p_name: username })) as { secret: string }[];
    if (!claim || !(await checkPassword(password, claim.secret))) return json({ error: 'wrong-login' }, 401);
    await call(`identities?provider=eq.local&provider_id=eq.${username}`, { method: 'PATCH', body: JSON.stringify({ attempts: 0, locked_until: null }) });
    if (!(await mailLink(env, call, f, 'verify', username, email))) return json({ error: 'mail-failed' }, 429);
    // The address was changed: a link sent to the one before must not register that one.
    await call(`email_tokens?purpose=eq.verify&username=eq.${username}&email=neq.${encodeURIComponent(email)}`, { method: 'DELETE' }).catch(() => undefined);
    return json({ ok: true });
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
    // Merged, deleted, or the password reset since this cookie was made.
    if (!(await liveIdentities(base, session)).length) return json({ error: 'login-required' }, 401);
    if (request.method === 'GET') {
      const res = await call(`${mine}&select=id,name,places,preference&order=created_at.desc&limit=100`);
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
