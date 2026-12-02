import { useEffect, useState } from 'react';
import { trainProgress, type TrainFix, type TrainProgress } from '../domain/trainTracking';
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
    setTracking({ state: 'loading' });
    const poll = async () => {
      try {
        const res = await fetch(`${apiBase}/position/subway?line=${encodeURIComponent(leg.line)}`);
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { trains?: TrainFix[] };
        const train = body.trains?.find((t) => t.trainNo === trainNo);
        if (!live) return;
        setTracking(train ? { state: 'ok', progress: trainProgress(leg, train), receivedAt: train.receivedAt } : { state: 'not-found' });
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
