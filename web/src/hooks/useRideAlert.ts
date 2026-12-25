import { useCallback, useEffect, useRef, useState } from 'react';
import { alertSupport, isTimed, type AlertRide, type AlertSupport } from '../domain/rideAlert';

const ON = 'teum:alerts';
/** Set while the server may be following a ride of this device, so a reload can still end it. */
const RIDING = 'teum:alert-ride';

const stored = (key: string) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};
const store = (key: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    /* asked again next time */
  }
};

const support = (): AlertSupport =>
  alertSupport({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    standalone: matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true,
    push: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    permission: 'Notification' in window ? Notification.permission : 'default',
  });

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

/** Shown by the page itself, without the server: for what the phone sees while the page is open. */
function show(title: string, body: string) {
  void navigator.serviceWorker
    .getRegistration('/sw.js')
    .then((r) => r?.showNotification(title, { body, icon: '/icon-192.png', tag: 'teum-ride', renotify: true, lang: 'ko' } as NotificationOptions))
    .catch(() => {});
}

export interface RideAlert {
  support: AlertSupport;
  on: boolean;
  /** The server is following the ride on screen. */
  following: boolean;
  /** The server will say something at the expected time; it cannot see the vehicle. */
  timed: boolean;
  busy: boolean;
  problem: string | null;
  turnOn(): void;
  turnOff(): void;
  /** Says something now, unless the server says it already. */
  say(message: { title: string; body: string }): void;
}

/** Whether the user turned the alerts on, without waiting for the hook. */
export const alertsOn = () => stored(ON);

interface Options {
  apiBase: string;
  /** Real routes are on screen, so the button may be offered. */
  ready: boolean;
  ride: AlertRide | null;
  /** Until the vehicle is where the user gets on or off. */
  seconds: number;
  /** The same for a timed ride once the screen is off, when the phone can no longer say it first. */
  away?: number;
  /** `seconds` now comes from the vehicle's own position. */
  better: boolean;
  /** The phone's position shows that the user is there. */
  arrived: boolean;
  /** A guidance was cut off, so its ride is not over yet. */
  hold: boolean;
}

/**
 * The alerts of this device: asks for permission, and tells the server which train or bus to follow
 * while `ride` is set. Without a server that can send them there is nothing.
 */
export function useRideAlert({ apiBase, ready, ride, seconds, away = seconds, better, arrived, hold }: Options): RideAlert | null {
  const [state, setState] = useState<AlertSupport>(support);
  const [on, setOn] = useState(() => stored(ON) && support() === 'ready' && Notification.permission === 'granted');
  const [key, setKey] = useState<Uint8Array | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Before the button is pressed: Safari takes the request only right after a tap.
  const wanted = !!apiBase && (ready || on || stored(RIDING));
  useEffect(() => {
    if (!wanted || key) return;
    let live = true;
    void fetch(`${apiBase}/alerts`)
      .then((r) => (r.ok ? (r.json() as Promise<{ key?: string }>) : null))
      .then((b) => live && b?.key && setKey(bytes(b.key)))
      .catch(() => {}); // no server, no button
    if (state === 'ready') void navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => {
      live = false;
    };
  }, [apiBase, wanted, key, state]);

  // Settings may be changed while the page is in the background.
  useEffect(() => {
    const check = () => {
      const now = support();
      setState(now);
      if (now !== 'ready' || Notification.permission !== 'granted') setOn(false);
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);

  const send = useCallback(
    async (method: 'POST' | 'DELETE', sub: PushSubscription, body: object = {}) => {
      const res = await fetch(`${apiBase}/alerts`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), ...body }), keepalive: true });
      if (!res.ok) throw new Error(String(res.status));
    },
    [apiBase],
  );
  const subscription = async () => (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription() ?? null;
  /** Kept, so that nothing has to be looked up while the page is being hidden. */
  const address = useRef<PushSubscription | null>(null);
  // One at a time and in order, so an end is never overtaken by the ride before it.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const next = useCallback(<T,>(job: () => Promise<T>) => {
    const run = line.current.then(job);
    line.current = run.catch(() => {});
    return run;
  }, []);

  const turnOn = async () => {
    if (!key) return;
    setBusy(true);
    setProblem(null);
    try {
      const answer = await Notification.requestPermission();
      setState(support());
      if (answer !== 'granted') return;
      await navigator.serviceWorker.register('/sw.js');
      const { pushManager } = await navigator.serviceWorker.ready;
      let sub = await pushManager.getSubscription();
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await send('POST', sub, { test: true });
      store(ON, true);
      setOn(true);
    } catch {
      setProblem('알림을 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const turnOff = () => {
    store(ON, false);
    store(RIDING, false);
    setOn(false);
    void next(async () => {
      const sub = await subscription();
      if (!sub) return;
      await send('DELETE', sub).catch(() => {});
      await sub.unsubscribe();
    }).catch(() => {});
  };

  // Sent once when a vehicle is chosen, and once more when its position gives a better estimate.
  const id = on && ride ? JSON.stringify(ride) : null;
  // A position lost again must not send the ride once more with a worse estimate.
  const known = useRef<string | null>(null);
  if (known.current !== id) known.current = null;
  if (id && better) known.current = id;
  const placed = known.current !== null;
  const left = useRef(seconds);
  // A timed ride goes by the clock alone, so the server is told when the estimate changes, and once more
  // when the page is hidden: from then on nothing here can correct it.
  const timed = isTimed(ride);
  const sent = useRef({ due: 0, at: 0 });
  const [retime, setRetime] = useState(0);
  // Some phones let a hidden page run on for a while.
  const wait = timed && document.visibilityState === 'hidden' ? away : seconds;
  left.current = wait;
  const due = Date.now() + wait * 1000;
  if (timed && following === id && wait > 0 && Math.abs(due - sent.current.due) >= 60_000 && Date.now() - sent.current.at >= 30_000) {
    sent.current = { due, at: Date.now() };
    setRetime(retime + 1);
  }
  const hidden = useRef(away);
  hidden.current = away;
  useEffect(() => {
    if (!timed || !id || !apiBase) return;
    const leave = () => {
      // Not once it was due: it has been said by then.
      if (document.visibilityState !== 'hidden' || sent.current.due <= Date.now()) return;
      const at = Math.max(0, Math.round(hidden.current));
      sent.current = { due: Date.now() + at * 1000, at: Date.now() };
      void next(async () => {
        const sub = address.current ?? (await subscription());
        if (sub) await send('POST', sub, { ride: { ...JSON.parse(id), seconds: at } });
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, [apiBase, id, timed, next, send]);
  useEffect(() => {
    if (!apiBase) return;
    if (!id) {
      setFollowing(null);
      if (hold || !stored(RIDING)) return;
      store(RIDING, false);
      void next(async () => {
        const sub = await subscription();
        if (sub) await send('DELETE', sub);
      }).catch(() => {});
      return;
    }
    let live = true;
    store(RIDING, true);
    void next(async () => {
      if (!live) return;
      const sub = await subscription();
      if (!sub) throw new Error('no-subscription');
      address.current = sub;
      sent.current = { due: Date.now() + left.current * 1000, at: Date.now() };
      await send('POST', sub, { ride: { ...JSON.parse(id), seconds: Math.max(0, Math.round(left.current)) } });
      if (!live) return;
      setFollowing(id);
      setProblem(null);
    }).catch((e: unknown) => {
      if (!live) return;
      // The browser dropped the subscription: it has to be turned on again.
      if (e instanceof Error && e.message === 'no-subscription') setOn(false);
      setFollowing(null);
      setProblem('알림을 예약하지 못했습니다. 안내 방송과 도착 안내판을 확인해 주세요.');
    });
    return () => {
      live = false;
    };
  }, [apiBase, id, placed, hold, next, send, retime]);

  // Seen by the phone itself, so said at once and without the server.
  useEffect(() => {
    if (!on || !arrived) return;
    show('목적지에 도착했습니다', '틈에서 안내를 마쳐 주세요');
  }, [on, arrived]);

  // Without a key the server has no alerts, and nothing is offered.
  const sentNow = !!id && following === id;
  // A timed ride leaves the word to the phone, which knows better while it can see where it is.
  const isFollowing = sentNow && !timed;
  const say: RideAlert['say'] = (m) => {
    if (on && !isFollowing) show(m.title, m.body);
  };
  return key ? { support: state, on, following: isFollowing, timed: sentNow && timed, busy, problem, turnOn: () => void turnOn(), turnOff, say } : null;
}
