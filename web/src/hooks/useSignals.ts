import { useEffect, useState } from 'react';
import { junctionPositions, mergeSignals, type JunctionPosition, type SignalIntersection, type SignalsPayload } from '../data/realtime/signals';
import { nextDelay, PAUSE_MS } from '../data/realtime/signalPoll';
import type { LatLng } from '../domain/types';

interface State { intersections: SignalIntersection[]; junctions: JunctionPosition[]; receivedAt: number; limited: boolean }
const NONE: State = { intersections: [], junctions: [], receivedAt: 0, limited: false };

// Shared by every step, so changing step or moving on does not cause extra calls.
let lastFetchAt = 0;
let pausedUntil = 0;

/**
 * Poll pedestrian signals for the given crosswalk middles while enabled; keeps the last good answer.
 * The provider allows 1,000 calls a day: nothing is asked without a crosswalk or with the tab
 * hidden, and after it refuses for the limit the polling rests for ten minutes.
 */
export function useSignals(apiBase: string, points: LatLng[], enabled: boolean): State {
  const [state, setState] = useState<State>(NONE);
  const at = points.map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`).join(';');
  useEffect(() => {
    if (!enabled || !apiBase || !at) {
      setState(NONE);
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const [lat, lng] = at.split(';')[0]!.split(',');
    const later = (ms: number) => {
      if (live) timer = setTimeout(poll, ms);
    };
    const poll = async () => {
      if (Date.now() < pausedUntil) {
        setState({ ...NONE, limited: true });
        return later(pausedUntil - Date.now());
      }
      if (document.hidden) return later(nextDelay([], 0));
      lastFetchAt = Date.now();
      let body: SignalsPayload | null = null;
      try {
        const res = await fetch(`${apiBase}/signals?lat=${lat}&lng=${lng}&at=${at}`);
        body = res.ok ? ((await res.json()) as SignalsPayload) : null;
      } catch {
        body = null;
      }
      if (body?.upstreamError?.includes('429')) pausedUntil = Date.now() + PAUSE_MS;
      if (!live) return;
      if (body?.upstreamError?.includes('429')) return void poll();
      if (!body || body.upstreamError) return later(nextDelay([], 0)); // keep the last answer
      const now = Date.now();
      const got = [{ arrivedAt: now, intersections: body.intersections }];
      const intersections = mergeSignals(got, now);
      setState({ intersections, junctions: junctionPositions(got), receivedAt: now, limited: false });
      later(nextDelay(intersections, 0));
    };
    later(Math.max(0, lastFetchAt + 3_000 - Date.now()));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [apiBase, at, enabled]);
  return state;
}
