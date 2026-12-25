import { useEffect, useState } from 'react';
import { inOwnTime } from '../data/ownTime';
import { isExpress, lineName } from '../domain/line';
import { offList, onList, trainProgress, type TrainFix, type TrainProgress } from '../domain/trainTracking';
import type { TransitLeg } from '../domain/types';

export type Tracking =
  | { state: 'off' }
  | { state: 'loading' }
  | { state: 'ok'; progress: TrainProgress; receivedAt: number | null }
  | { state: 'not-found' }
  | { state: 'error' };

/**
 * Follow one train (by number) on its line with /api/position/subway, every `intervalMs`,
 * while `leg` and `trainNo` are set. Nothing is stored.
 */
export function useTrainTracking(apiBase: string, leg: TransitLeg | null, trainNo: string | null, intervalMs = 30_000): Tracking {
  const [tracking, setTracking] = useState<Tracking>({ state: 'off' });
  useEffect(() => {
    if (!apiBase || !leg || leg.mode !== 'SUBWAY' || !trainNo) {
      setTracking({ state: 'off' });
      return;
    }
    let live = true;
    let last: TrainProgress | null = null;
    setTracking({ state: 'loading' });
    const poll = async () => {
      try {
        const res = await fetch(`${apiBase}/position/subway?line=${encodeURIComponent(lineName(leg.line))}`);
        if (!res.ok) throw new Error(String(res.status));
        const body = inOwnTime((await res.json()) as { trains?: TrainFix[]; upstreamError?: string });
        // INFO-200: no train of the line is known now.
        if (body.upstreamError && !/^INFO-200/.test(body.upstreamError)) throw new Error('upstream');
        const train = body.trains?.find((t) => t.trainNo === trainNo);
        if (!live) return;
        if (!train) return setTracking({ state: 'not-found' });
        const seen = trainProgress(leg, train);
        if (onList(leg, train.station)) last = seen;
        const progress = onList(leg, train.station) ? seen : offList(last, seen, leg.to.name, isExpress(leg.line));
        setTracking({ state: 'ok', progress, receivedAt: train.receivedAt });
      } catch {
        if (live) setTracking({ state: 'error' });
      }
    };
    void poll();
    const id = setInterval(() => !document.hidden && void poll(), intervalMs);
    const onVisible = () => !document.hidden && void poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [apiBase, leg, trainNo, intervalMs]);
  return tracking;
}
