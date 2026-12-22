import { useEffect, useState } from 'react';
import type { SignalIntersection, SignalsPayload } from '../data/realtime/signals';
import type { LatLng } from '../domain/types';

export interface SignalSpot {
  position: LatLng;
  radius: number;
}

/**
 * Poll pedestrian signals around each spot (the user, and crosswalks ahead on the route) every
 * `intervalMs` while enabled, merged by intersection; keeps the last good answer.
 */
export function useSignals(apiBase: string, spots: SignalSpot[], enabled: boolean, intervalMs = 5_000) {
  const [state, setState] = useState<{ intersections: SignalIntersection[]; receivedAt: number }>({ intersections: [], receivedAt: 0 });
  // ~50 m steps, so GPS jitter does not restart polling.
  const query = spots
    .map((s) => `lat=${(Math.round(s.position[0] / 0.0005) * 0.0005).toFixed(4)}&lng=${(Math.round(s.position[1] / 0.0005) * 0.0005).toFixed(4)}&radius=${s.radius}`)
    .join(';');
  useEffect(() => {
    if (!enabled || !apiBase || !query) {
      setState({ intersections: [], receivedAt: 0 });
      return;
    }
    let live = true;
    const poll = async () => {
      if (document.hidden) return;
      const answers = await Promise.all(
        query.split(';').map(async (q) => {
          try {
            const res = await fetch(`${apiBase}/signals?${q}`);
            const body = res.ok ? ((await res.json()) as SignalsPayload) : null;
            return body && !body.upstreamError ? body.intersections : null;
          } catch {
            return null;
          }
        }),
      );
      if (!live || answers.every((a) => !a)) return; // keep the last answer
      const byId = new Map(answers.flatMap((a) => a ?? []).filter((i) => i.signals.length).map((i) => [i.id, i]));
      setState({ intersections: [...byId.values()], receivedAt: Date.now() });
    };
    void poll();
    const id = setInterval(poll, intervalMs);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [apiBase, query, enabled, intervalMs]);
  return state;
}
