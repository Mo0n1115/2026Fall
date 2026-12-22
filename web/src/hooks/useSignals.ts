import { useEffect, useState } from 'react';
import type { SignalIntersection, SignalsPayload } from '../data/realtime/signals';
import type { LatLng } from '../domain/types';

/** Poll nearby pedestrian signals every `intervalMs` while enabled; keeps the last good answer. */
export function useSignals(apiBase: string, position: LatLng | null, enabled: boolean, intervalMs = 5_000) {
  const [state, setState] = useState<{ intersections: SignalIntersection[]; receivedAt: number }>({ intersections: [], receivedAt: 0 });
  const lat = position?.[0], lng = position?.[1];
  // Re-query when the user has moved ~50 m (4 decimals ≈ 11 m, so round to 3.5-ish via 0.0005 steps).
  const key = lat === undefined || lng === undefined ? '' : `${Math.round(lat / 0.0005)}:${Math.round(lng / 0.0005)}`;
  useEffect(() => {
    if (!enabled || !apiBase || !key || lat === undefined || lng === undefined) {
      setState({ intersections: [], receivedAt: 0 });
      return;
    }
    let live = true;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`${apiBase}/signals?lat=${lat}&lng=${lng}`);
        if (!res.ok) return;
        const body = (await res.json()) as SignalsPayload;
        if (live && !body.upstreamError) setState({ intersections: body.intersections.filter((i) => i.signals.length), receivedAt: Date.now() });
      } catch {
        /* keep the last answer */
      }
    };
    void poll();
    const id = setInterval(poll, intervalMs);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [apiBase, key, enabled, intervalMs]);
  return state;
}
