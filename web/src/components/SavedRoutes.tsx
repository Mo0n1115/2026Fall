import { Icon } from './Icon';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { defaultName, toSaved, type SavedRoute } from '../domain/savedRoute';
import { placesKey, placesLabel } from '../domain/recent';
import { usePlaceNames, type NameSearch } from '../hooks/usePlaceNames';
import type { Place } from '../domain/types';
import type { Preference } from './PreferenceToggle';
import { ResetForm } from './EmailForms';
import { Methods, SignIn, type Me } from './SignIn';

export type Tab = 'route' | 'result' | 'saved' | 'account';

interface Props {
  apiBase: string;
  /** Which tab is showing; it stays mounted on the others so sign-in and the list are kept. */
  tab: Tab;
  onTab(tab: Tab): void;
  /** Places of the search on screen (origin, waypoints, destination), if any. */
  places: Place[] | null;
  preference: Preference;
  /** Where the search on screen keeps its save button. */
  saveSlot: HTMLElement | null;
  /** Looks the places up again and searches; resolves to a message when it cannot. */
  onOpen(route: SavedRoute): Promise<string | null>;
  /** Finds the names of saved places. */
  search: NameSearch;
}

/** Sign-in and the list of saved routes. Shows nothing when the server has no login set up. */
export function SavedRoutes({ apiBase, tab, onTab, places, preference, saveSlot, onOpen, search }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Whether someone is signed in could not be found out. */
  const [unknown, setUnknown] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [removed, setRemoved] = useState<SavedRoute | null>(null);
  const [opening, setOpening] = useState('');
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const still = useReducedMotion();
  const names = usePlaceNames(tab === 'saved' ? routes.flatMap((r) => r.places) : [], search);
  /** A name nobody chose is made of the typed words; the places' own names say more. */
  const title = (r: SavedRoute) => (r.name === placesLabel(r.places).slice(0, 40) ? placesLabel(r.places, names) : r.name);
  const [mailed, setMailed] = useState<string | null>(null);

  // A link from a mail carries its token in the fragment; it is taken out of the address at once.
  useEffect(() => {
    const read = () => {
      const found = /^#(reset|verify)=([\w-]+)$/.exec(window.location.hash);
      if (!found) return;
      // Mails sent before the confirmation had a page of its own.
      if (found[1] === 'verify') return window.location.replace(`/verify.html#${found[2]}`);
      setMailed(found[2]!);
      onTab('account');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [onTab]);

  const load = useCallback(async () => {
    const res = await fetch(`${apiBase}/saved`).catch(() => null);
    if (res?.status === 401) return setMe((m) => m && { ...m, user: null });
    if (!res?.ok) return setMessage('저장한 경로를 불러오지 못했습니다');
    setRoutes(((await res.json()) as { routes: SavedRoute[] }).routes);
  }, [apiBase]);

  const refresh = useCallback(
    () => {
      setNotice(null);
      setUnknown(false);
      return fetch(`${apiBase}/auth/me`)
        .then((r) => (r.ok ? (r.json() as Promise<Me>) : Promise.reject(new Error(String(r.status)))))
        .then((m) => {
          setMe(m);
          setMessage(null);
          if (m.user) return load();
        })
        // What was known stays on screen.
        .catch(() => setUnknown(true));
    },
    [apiBase, load],
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    const login = url.searchParams.get('login');
    if (login) {
      onTab('account');
      url.searchParams.delete('login');
      window.history.replaceState(null, '', url);
    }
    void refresh().then(() => {
      if (login === 'linked') setNotice('로그인 방법을 연결했습니다');
      else if (login === 'relogin') setMessage('다시 로그인한 뒤 연결해 주세요');
      else if (login && login !== 'done' && login !== 'join') setMessage('로그인하지 못했습니다. 다시 시도해 주세요.');
    });
  }, [refresh, onTab]);

  // An address is confirmed from the mail, usually in another window than this one (always so for the app on an
  // iPhone's home screen): asked again on coming back, and every few seconds while waiting for it.
  const recheck = useCallback(() => {
    if (document.visibilityState === 'hidden') return;
    void fetch(`${apiBase}/auth/me`)
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .then((m) => m && setMe((was) => (JSON.stringify(was) === JSON.stringify(m) ? was : m)))
      .catch(() => {});
  }, [apiBase]);
  const local = tab === 'account' && !!me?.user?.local?.length;
  const waiting = local && !!me?.user?.local?.some((l) => l.pending);
  useEffect(() => {
    if (!local) return;
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, [local, recheck]);
  useEffect(() => {
    if (!waiting) return;
    recheck();
    const timer = setInterval(recheck, 10_000);
    return () => clearInterval(timer);
  }, [waiting, recheck]);

  const send = async (path: string, init: RequestInit) => {
    const res = await fetch(`${apiBase}${path}`, init).catch(() => null);
    if (!res?.ok) setMessage(res?.status === 409 ? '경로는 20개까지 저장할 수 있습니다. 하나를 지운 뒤 다시 저장해 주세요.' : res?.status === 401 ? '다시 로그인해 주세요' : '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    else setMessage(null);
    return !!res?.ok;
  };
  const add = (route: Omit<SavedRoute, 'id'>) => send('/saved', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(route) });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!places || !name?.trim()) return;
    if (await add({ name, places: places.map(toSaved), preference })) {
      setName(null);
      await load();
    }
  };
  const remove = async (route: SavedRoute) => {
    const before = routes;
    setRoutes((list) => list.filter((r) => r.id !== route.id));
    if (await send(`/saved?id=${route.id}`, { method: 'DELETE' })) setRemoved(route);
    else setRoutes(before);
  };
  const signOut = async (path: string, method: string) => {
    if (!(await send(path, { method }))) return;
    setMe((m) => m && { ...m, user: null });
    setRoutes([]);
    setLeaving(false);
    setRemoved(null);
    setNotice(null);
  };

  if (tab === 'route' || tab === 'result') {
    if (!saveSlot || !places || !me?.configured) return null;
    const saved = routes.some((r) => placesKey(r.places) === placesKey(places.map(toSaved)));
    return createPortal(
      <button
        type="button"
        className="ghost small"
        disabled={saving}
        onClick={async () => {
          // Signing in, a list that is full and an already saved trip are all dealt with on that tab.
          if (!me.user || saved) return onTab('saved');
          setSaving(true);
          if (await add({ name: defaultName(places), places: places.map(toSaved), preference })) await load().catch(() => undefined);
          else onTab('saved');
          setSaving(false);
        }}
      >
        <Icon name="bookmark" size={18} filled={saved} /> {saved ? '저장됨' : '저장'}
      </button>,
      saveSlot,
    );
  }
  // Shown whether or not someone is signed in, and before that is even known.
  if (tab === 'account' && mailed)
    return (
      <section className="saved" aria-label="메일 링크">
        <ResetForm apiBase={apiBase} token={mailed} onDone={() => void refresh()} onClose={() => setMailed(null)} />
      </section>
    );
  if (!me && unknown)
    return (
      <p className="note">
        로그인 정보를 불러오지 못했습니다{' '}
        <button type="button" className="ghost small" onClick={() => void refresh()}>
          다시
        </button>
      </p>
    );
  if (!me?.configured) return <p className="note">{me ? '지금은 로그인을 쓸 수 없습니다' : '불러오는 중…'}</p>;
  if (!me.user)
    return (
      <section className="saved" aria-label={tab === 'saved' ? '저장한 경로' : '로그인'}>
        {tab === 'saved' ? (
          <>
            <h2>저장한 경로</h2>
            <p className="muted">로그인하면 자주 가는 경로를 저장할 수 있습니다</p>
            <button type="button" className="primary wide" onClick={() => onTab('account')}>
              로그인하러 가기
            </button>
          </>
        ) : (
          <>
            <SignIn apiBase={apiBase} me={me} onDone={(n) => void refresh().then(() => setNotice(n ?? null))} onCancel={() => void send('/auth/logout', { method: 'POST' }).then((ok) => (ok ? refresh() : undefined))} />
            {message && <p className="error" role="alert">{message}</p>}
          </>
        )}
      </section>
    );

  if (tab === 'account')
    return (
      <section className="saved" aria-label="계정">
        <header>
          <h2>{me.user.name}</h2>
          <button className="ghost small" onClick={() => signOut('/auth/logout', 'POST')}>
            로그아웃
          </button>
        </header>
        {notice && <p className="fine" role="status">{notice}</p>}
        <Methods apiBase={apiBase} me={me} onMailed={recheck} onDone={(n) => void refresh().then(() => setNotice(n ?? '로그인 방법을 연결했습니다'))} />
        {message && <p className="error" role="alert">{message}</p>}
        {leaving ? (
          <p className="undo">
            계정을 삭제하시겠습니까? 연결한 로그인 방법과 저장한 경로도 모두 지워집니다.
            <button className="ghost small danger" onClick={() => signOut('/saved?all=1', 'DELETE')}>
              계정 삭제
            </button>
            <button className="ghost small" onClick={() => setLeaving(false)}>
              취소
            </button>
          </p>
        ) : (
          <button className="link-small" onClick={() => setLeaving(true)}>
            계정 삭제
          </button>
        )}
      </section>
    );

  return (
    <section className="saved" aria-label="저장한 경로">
      <h2>저장한 경로</h2>
      {places &&
        (name === null ? (
          <button className="ghost wide" onClick={() => setName(defaultName(places))}>
            <Icon name="bookmark" size={18} /> 지금 경로 저장
          </button>
        ) : (
          <form className="save-form" onSubmit={save}>
            <input aria-label="경로 이름" value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="primary small" disabled={!name.trim()}>
              저장
            </button>
            <button type="button" className="ghost small" onClick={() => setName(null)}>
              취소
            </button>
          </form>
        ))}
      {routes.length === 0 && !places && <p className="muted">홈에서 경로를 검색한 뒤 저장해 보세요</p>}
      <ul>
        <AnimatePresence initial={false}>
          {routes.map((r) => (
            <motion.li
              key={r.id}
              layout={!still}
              initial={{ opacity: 0, scale: still ? 1 : 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: still ? 1 : 0.96 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
            >
              <Icon name="bookmark" filled />
              <button
                className="saved-open"
                disabled={opening === r.id}
                onClick={async () => {
                  setOpening(r.id);
                  const failed = await onOpen(r).catch(() => '장소를 찾지 못했습니다. 다시 검색해 주세요.');
                  setMessage(failed);
                  setOpening('');
                }}
              >
                <strong>{title(r)}</strong>
                <small>{opening === r.id ? '장소를 다시 찾는 중…' : placesLabel(r.places, names)}</small>
              </button>
              <button className="icon-button" aria-label={`${title(r)} 삭제`} onClick={() => remove(r)}>
                <Icon name="close" />
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {removed && (
        <p className="undo" role="status">
          ‘{title(removed)}’ 경로를 지웠습니다
          <button
            className="ghost small"
            onClick={async () => {
              if (await add(removed)) {
                setRemoved(null);
                await load();
              }
            }}
          >
            되돌리기
          </button>
        </p>
      )}
      {message && <p className="error" role="alert">{message}</p>}
    </section>
  );
}
