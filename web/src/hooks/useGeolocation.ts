import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_ACCURACY_M } from '../domain/guidance';
import type { LatLng } from '../domain/types';

export interface GeoFix {
  position: LatLng;
  accuracy: number;
  timestamp: number;
}

export type GeoStatus = 'off' | 'requesting' | 'watching' | 'denied' | 'unavailable' | 'unsupported';

const BEAT_MS = 5_000;
/** Beats without a location, while the page is on, after which it counts as not found: ten seconds more than one stays usable. */
const LOST_BEATS = 8;
/** Nothing heard for this long while watching: the browser has dropped the watch. Shorter than a location stays usable. */
const SILENT_MS = 25_000;

/** Fails on its own a little after the time limit, as a request cut off by leaving the app may never be answered. */
const once = (options: PositionOptions & { timeout: number }) =>
  new Promise<GeolocationPosition>((done, fail) => {
    setTimeout(() => fail(new Error('no answer')), options.timeout + 2_000);
    navigator.geolocation.getCurrentPosition(done, fail, options);
  });
const shown = () =>
  new Promise<void>((done) => {
    const look = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', look);
      done();
    };
    document.addEventListener('visibilitychange', look);
    look();
  });

/**
 * Where the phone is now, or null. Asked a second time, less exactly, when the first gets no answer: indoors
 * there may be no exact one, and leaving the app cuts the first off. Not after a refusal.
 */
export async function currentPosition(): Promise<LatLng | null> {
  if (!('geolocation' in navigator)) return null;
  const at = (p: GeolocationPosition): LatLng => [p.coords.latitude, p.coords.longitude];
  try {
    return at(await once({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }));
  } catch (e) {
    if ((e as GeolocationPositionError).code === 1) return null; // PERMISSION_DENIED
  }
  await shown();
  return once({ enableHighAccuracy: false, timeout: 8_000, maximumAge: 30_000 }).then(at, () => null);
}

/**
 * Foreground-only location watching. Positions stay in memory; this hook stores and sends nothing.
 * Watching stops when `stop` is called or the component unmounts.
 */
export function useGeolocation() {
  const [status, setStatus] = useState<GeoStatus>('off');
  const [fix, setFix] = useState<GeoFix | null>(null);
  /**
   * No location for a while although the page was on. Counted in beats and not by the clock, which jumps while
   * the app is away: on coming back it is being looked for, not lost.
   */
  const [lost, setLost] = useState(false);
  const beats = useRef(0);
  const watchId = useRef<number | null>(null);
  const heard = useRef(0);
  /** Counts the watches: what an earlier one still says is not listened to. */
  const turn = useRef(0);

  const clear = () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  };
  const looking = () => {
    beats.current = 0;
    setLost(false);
  };
  /** When a location last came, as opposed to an error. */
  const got = useRef(0);
  const take = (p: GeolocationPosition) => {
    got.current = Date.now();
    if (p.coords.accuracy <= MAX_ACCURACY_M) looking();
    setFix({ position: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy, timestamp: p.timestamp });
    setStatus('watching');
  };
  const watch = useCallback(() => {
    clear();
    heard.current = Date.now();
    const mine = ++turn.current;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (turn.current !== mine) return; // of a watch given up
        heard.current = Date.now();
        take(p);
      },
      (err) => {
        if (turn.current !== mine) return;
        heard.current = Date.now();
        if (err.code === err.PERMISSION_DENIED) {
          clear();
          turn.current++;
          setStatus('denied');
        } else setStatus('unavailable'); // keep watching; the browser may recover
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
    // Unless it was refused while being set up.
    if (turn.current === mine) watchId.current = id;
    else navigator.geolocation.clearWatch(id);
  }, []);

  const stop = useCallback(() => {
    clear();
    turn.current++;
    setStatus('off');
  }, []);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) return setStatus('unsupported');
    if (watchId.current !== null) return;
    setStatus('requesting');
    looking();
    watch();
  }, [watch]);

  // An iPhone stops telling where it is once the app was left, and does not take it up again by itself.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'hidden' || watchId.current === null) return;
      looking();
      watch();
      // The exact one may take a while; a rougher one comes sooner and stands in for it.
      const mine = turn.current;
      const asked = Date.now();
      navigator.geolocation.getCurrentPosition((p) => turn.current === mine && got.current < asked && take(p), () => {}, { enableHighAccuracy: false, timeout: 8_000, maximumAge: 5_000 });
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden' || watchId.current === null) return;
      if (++beats.current >= LOST_BEATS) setLost(true);
      if (Date.now() - heard.current > SILENT_MS) watch();
    }, BEAT_MS);
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      clearInterval(timer);
      clear();
    };
  }, [watch]);

  const active = status === 'requesting' || status === 'watching' || status === 'unavailable';
  return { status, fix, lost, start, stop, active };
}
