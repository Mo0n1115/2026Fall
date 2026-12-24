import { useEffect, useState } from 'react';
import { busFix, type BusFix } from '../data/realtime/busPosition';

/** Only asked when the phone's location cannot place the rider, and then this seldom. */
const POLL_MS = 60_000;
const lastAsked = new Map<string, number>(); // kept across pauses, so switching on and off asks no more often

/** Where the chosen bus is, while `wanted` and the page is visible; null when unknown. */
export function useBusFix(apiBase: string, vehId: string | null, wanted: boolean): BusFix | null {
  const [state, setState] = useState<{ vehId: string; fix: BusFix } | null>(null);
  useEffect(() => {
    if (!apiBase || !vehId || !wanted) return;
    let live = true;
    const ask = async () => {
      if (document.visibilityState === 'hidden' || Date.now() - (lastAsked.get(vehId) ?? 0) < POLL_MS) return;
      lastAsked.set(vehId, Date.now());
      try {
        const res = await fetch(`${apiBase}/buspos?vehId=${vehId}`);
        const fix = res.ok ? busFix((await res.json()) as { rows?: Record<string, unknown>[] }) : null;
        if (live && fix) setState({ vehId, fix });
      } catch {
        /* keep the last position; an old one is ignored by its time */
      }
    };
    void ask();
    const timer = setInterval(ask, 5_000); // the guard above keeps requests a minute apart
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [apiBase, vehId, wanted]);
  return state && state.vehId === vehId ? state.fix : null;
}
