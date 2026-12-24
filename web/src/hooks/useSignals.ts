import { useEffect, useState } from 'react';
import { junctionPositions, mergeSignals, type JunctionPosition, type SignalIntersection, type SignalsPayload } from '../data/realtime/signals';
import { hasEnded, nextDelay, PAUSE_MS, POLL_MS } from '../data/realtime/signalPoll';
import type { LatLng } from '../domain/types';

interface State { intersections: SignalIntersection[]; junctions: JunctionPosition[]; receivedAt: number; limited: boolean; failed: string | null }
const NONE: State = { intersections: [], junctions: [], receivedAt: 0, limited: false, failed: null };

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
    let tries = 0; // quick queries since a countdown ended
    const [lat, lng] = at.split(';')[0]!.split(',');
    const later = (ms: number) => {
      if (live) timer = setTimeout(poll, ms);
    };
    const poll = async () => {
      if (Date.now() < pausedUntil) {
        setState({ ...NONE, limited: true });
        return later(pausedUntil - Date.now());
      }
      if (document.hidden) return later(POLL_MS);
      lastFetchAt = Date.now();
      let body: SignalsPayload | null = null;
      let status = '연결 실패';
      try {
        const res = await fetch(`${apiBase}/signals?lat=${lat}&lng=${lng}&at=${at}`);
        status = `HTTP ${res.status}`;
        body = res.ok ? ((await res.json()) as SignalsPayload) : null;
      } catch {
        body = null;
      }
      if (body?.upstreamError?.includes('429')) pausedUntil = Date.now() + PAUSE_MS;
      if (!live) return;
      if (body?.upstreamError?.includes('429')) return void poll();
      if (!body || body.upstreamError) {
        const failed = body?.upstreamError?.slice(0, 40) ?? status;
        setState((s) => ({ ...s, failed })); // keep the last answer
        return later(POLL_MS);
      }
      const now = Date.now();
      const got = [{ arrivedAt: now, intersections: body.intersections }];
      const intersections = mergeSignals(got, now);
      setState({ intersections, junctions: junctionPositions(got), receivedAt: now, limited: false, failed: null });
      later(nextDelay(intersections, tries));
      tries = hasEnded(intersections) ? tries + 1 : 0;
    };
    later(Math.max(0, lastFetchAt + 3_000 - Date.now()));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [apiBase, at, enabled]);
  return state;
}
