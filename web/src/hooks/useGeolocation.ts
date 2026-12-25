import { useCallback, useEffect, useRef, useState } from 'react';
import type { LatLng } from '../domain/types';

export interface GeoFix {
  position: LatLng;
  accuracy: number;
  timestamp: number;
}

export type GeoStatus = 'off' | 'requesting' | 'watching' | 'denied' | 'unavailable' | 'unsupported';

/**
 * Foreground-only location watching. Positions stay in memory; this hook stores and sends nothing.
 * Watching stops when `stop` is called or the component unmounts.
 */
export function useGeolocation() {
  const [status, setStatus] = useState<GeoStatus>('off');
  const [fix, setFix] = useState<GeoFix | null>(null);
  const watchId = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setStatus('off');
  }, []);

  const start = useCallback(() => {
    if (!('geolocation' in navigator)) return setStatus('unsupported');
    if (watchId.current !== null) return;
    setStatus('requesting');
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        setFix({ position: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy, timestamp: p.timestamp });
        setStatus('watching');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
          watchId.current = null;
          setStatus('denied');
        } else setStatus('unavailable'); // keep watching; the browser may recover
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
    );
  }, []);

  useEffect(() => () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
  }, []);

  const active = status === 'requesting' || status === 'watching' || status === 'unavailable';
  return { status, fix, start, stop, active };
}
