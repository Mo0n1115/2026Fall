import { useEffect, useState } from 'react';
import { junctionPositions, mergeSignals, type JunctionPosition, type SignalIntersection, type SignalsPayload } from '../data/realtime/signals';
import type { LatLng } from '../domain/types';

export interface SignalSpot {
  position: LatLng;
  radius: number;
  /** A moving position (GPS): rounded so jitter does not restart polling. */
  moving?: boolean;
}

const NONE = { intersections: [], junctions: [], receivedAt: 0 };

/**
 * Poll pedestrian signals around each spot (the user, and crosswalks ahead on the route) every
 * `intervalMs` while enabled, merged by intersection; keeps the last good answer.
 */
export function useSignals(apiBase: string, spots: SignalSpot[], enabled: boolean, intervalMs = 5_000) {
  const [state, setState] = useState<{ intersections: SignalIntersection[]; junctions: JunctionPosition[]; receivedAt: number }>(NONE);
  // GPS in ~50 m steps; fixed points (crosswalks) as they are.
  const query = spots
    .map(({ position, radius, moving }) => {
      const [lat, lng] = moving ? position.map((v) => Math.round(v / 0.0005) * 0.0005) : position;
      return `lat=${lat!.toFixed(5)}&lng=${lng!.toFixed(5)}&radius=${radius}`;
    })
    .join(';');
  useEffect(() => {
    if (!enabled || !apiBase || !query) {
      setState(NONE);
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
            return body && !body.upstreamError ? { arrivedAt: Date.now(), intersections: body.intersections } : null;
          } catch {
            return null;
          }
        }),
      );
      if (!live || answers.every((a) => !a)) return; // keep the last answer
      const now = Date.now();
      const got = answers.flatMap((a) => (a ? [a] : []));
      setState({ intersections: mergeSignals(got, now), junctions: junctionPositions(got), receivedAt: now });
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
