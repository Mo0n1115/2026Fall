import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { defaultName, toSaved, type SavedRoute } from '../domain/savedRoute';
import type { Place } from '../domain/types';
import type { Preference } from './SearchForm';
import { Methods, SignIn, type Me } from './SignIn';

interface Props {
  apiBase: string;
  /** Places of the search on screen (origin, waypoints, destination), if any. */
  places: Place[] | null;
  preference: Preference;
  /** Looks the places up again and searches; resolves to a message when it cannot. */
  onOpen(route: SavedRoute): Promise<string | null>;
}

/** Sign-in and the list of saved routes. Shows nothing when the server has no login set up. */
export function SavedRoutes({ apiBase, places, preference, onOpen }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removed, setRemoved] = useState<SavedRoute | null>(null);
  const [opening, setOpening] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [open, setOpen] = useState(false);
  const still = useReducedMotion();

  const load = useCallback(async () => {
    const res = await fetch(`${apiBase}/saved`);
    if (res.status === 401) return setMe((m) => m && { ...m, user: null });
    if (!res.ok) return setMessage('저장한 경로를 불러오지 못했어요');
    setRoutes(((await res.json()) as { routes: SavedRoute[] }).routes);
  }, [apiBase]);

  const refresh = useCallback(
    () =>
      fetch(`${apiBase}/auth/me`)
        .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
        .then((m) => {
          setMe(m);
          setMessage(null);
          if (m?.user) return load();
        })
        .catch(() => undefined),
    [apiBase, load],
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    const login = url.searchParams.get('login');
    if (login) {
      url.searchParams.delete('login');
      window.history.replaceState(null, '', url);
    }
    void refresh().then(() => {
      if (login === 'linked') setNotice('로그인 방법을 연결했어요');
      else if (login === 'relogin') setMessage('다시 로그인한 뒤 연결해 주세요');
      else if (login && login !== 'done') setMessage('로그인하지 못했어요 · 다시 시도해 주세요');
    });
  }, [refresh]);

  if (!me?.configured) return null;
  if (!me.user)
    return (
      <section className="saved login" aria-label="로그인">
        <SignIn apiBase={apiBase} me={me} onDone={refresh} />
        {message && <p className="error" role="alert">{message}</p>}
      </section>
    );

  const send = async (path: string, init: RequestInit) => {
    const res = await fetch(`${apiBase}${path}`, init).catch(() => null);
    if (!res?.ok) setMessage(res?.status === 409 ? '저장은 20개까지예요 · 하나를 지워 주세요' : res?.status === 401 ? '다시 로그인해 주세요' : '처리하지 못했어요');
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
    setRoutes((list) => list.filter((r) => r.id !== route.id));
    if (await send(`/saved?id=${route.id}`, { method: 'DELETE' })) setRemoved(route);
    else await load();
  };
  const signOut = async (path: string, method: string) => {
    if (!(await send(path, { method }))) return;
    setMe((m) => m && { ...m, user: null });
    setRoutes([]);
    setLeaving(false);
    setRemoved(null);
  };

  // With results on screen the list stays folded, so it does not push them down.
  const listed = !places || open;
  return (
    <section className="saved" aria-label="저장한 경로">
      <header>
        <h2>저장한 경로</h2>
        <button className="ghost small" onClick={() => signOut('/auth/logout', 'POST')}>
          로그아웃
        </button>
      </header>
      {notice && <p className="fine" role="status">{notice}</p>}
      <Methods apiBase={apiBase} me={me} onDone={() => void refresh().then(() => setNotice('로그인 방법을 연결했어요'))} />
      {places &&
        (name === null ? (
          <button className="ghost wide" onClick={() => setName(defaultName(places))}>
            ☆ 지금 경로 저장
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
      {places && routes.length > 0 && (
        <button type="button" className="add-via" aria-expanded={open} onClick={() => setOpen(!open)}>
          저장한 경로 {routes.length}개 {open ? '접기' : '보기'}
        </button>
      )}
      {routes.length === 0 && !places && <p className="muted">경로를 검색한 뒤 저장해 보세요</p>}
      <ul>
        <AnimatePresence initial={false}>
          {(listed ? routes : []).map((r) => (
            <motion.li
              key={r.id}
              layout={!still}
              initial={{ opacity: 0, scale: still ? 1 : 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: still ? 1 : 0.96 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
            >
              <button
                className="saved-open"
                disabled={opening === r.id}
                onClick={async () => {
                  setOpening(r.id);
                  setOpen(false);
                  setMessage(await onOpen(r).catch(() => '장소를 다시 찾지 못했어요'));
                  setOpening('');
                }}
              >
                <strong>{r.name}</strong>
                <small>{opening === r.id ? '장소를 다시 찾는 중…' : r.places.map((p) => ('current' in p ? '현재 위치' : p.q)).join(' → ')}</small>
              </button>
              <button className="ghost small" aria-label={`${r.name} 삭제`} onClick={() => remove(r)}>
                ✕
              </button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {removed && (
        <p className="undo" role="status">
          ‘{removed.name}’ 삭제함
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
      {leaving ? (
        <p className="undo">
          계정과 연결한 로그인 방법, 저장한 경로를 모두 지울까요?
          <button className="ghost small danger" onClick={() => signOut('/saved?all=1', 'DELETE')}>
            계정 삭제
          </button>
          <button className="ghost small" onClick={() => setLeaving(false)}>
            취소
          </button>
        </p>
      ) : (
        listed && <button className="link-small" onClick={() => setLeaving(true)}>
          계정 삭제
        </button>
      )}
    </section>
  );
}
