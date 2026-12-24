import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { defaultName, toSaved, type SavedRoute } from '../domain/savedRoute';
import type { Place } from '../domain/types';
import type { Preference } from './SearchForm';

interface Props {
  apiBase: string;
  /** Places of the search on screen (origin, waypoints, destination), if any. */
  places: Place[] | null;
  preference: Preference;
  /** Looks the places up again and searches; resolves to a message when it cannot. */
  onOpen(route: SavedRoute): Promise<string | null>;
}

type Me = { configured: boolean; user: { name: string } | null };

/** Kakao login and the list of saved routes. Shows nothing when the server has no login set up. */
export function SavedRoutes({ apiBase, places, preference, onOpen }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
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

  useEffect(() => {
    const url = new URL(window.location.href);
    const login = url.searchParams.get('login');
    if (login) {
      if (login !== 'done') setMessage('로그인하지 못했어요 · 다시 시도해 주세요');
      url.searchParams.delete('login');
      window.history.replaceState(null, '', url);
    }
    fetch(`${apiBase}/auth/me`)
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .then((m) => {
        setMe(m);
        if (m?.user) return load();
      })
      .catch(() => undefined);
  }, [apiBase, load]);

  if (!me?.configured) return null;
  if (!me.user)
    return (
      <div className="saved login">
        <a className="kakao-login" href={`${apiBase}/auth/login`}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M12 3C6.5 3 2 6.5 2 10.8c0 2.8 1.9 5.2 4.7 6.6L5.6 21l4.1-2.7c.7.1 1.5.2 2.3.2 5.5 0 10-3.5 10-7.7S17.5 3 12 3z" />
          </svg>
          카카오 로그인
        </a>
        <p className="fine">
          자주 가는 경로를 저장할 수 있어요. 카카오 회원번호와 장소 검색어·ID만 저장하고, 위치 좌표와 경로 결과는 저장하지 않아요.
        </p>
        {message && <p className="error" role="alert">{message}</p>}
      </div>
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
    setMe({ configured: true, user: null });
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
          저장한 경로를 모두 지울까요?
          <button className="ghost small danger" onClick={() => signOut('/saved?all=1', 'DELETE')}>
            모두 지우기
          </button>
          <button className="ghost small" onClick={() => setLeaving(false)}>
            취소
          </button>
        </p>
      ) : (
        listed && <button className="link-small" onClick={() => setLeaving(true)}>
          저장 정보 모두 삭제
        </button>
      )}
    </section>
  );
}
