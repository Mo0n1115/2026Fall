import { useEffect, useState } from 'react';
import { busFix, type BusFix } from '../data/realtime/busPosition';

const POLL_MS = 20_000;

/** Where the chosen bus is, asked for while the page is visible; null when unknown. */
export function useBusFix(apiBase: string, vehId: string | null): BusFix | null {
  const [state, setState] = useState<{ vehId: string; fix: BusFix } | null>(null);
  useEffect(() => {
    if (!apiBase || !vehId) return;
    let live = true;
    const ask = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(`${apiBase}/buspos?vehId=${vehId}`);
        const fix = res.ok ? busFix((await res.json()) as { rows?: Record<string, unknown>[] }) : null;
        if (live && fix) setState({ vehId, fix });
      } catch {
        /* keep the last position; an old one is ignored by its time */
      }
    };
    void ask();
    const timer = setInterval(ask, POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [apiBase, vehId]);
  return state && state.vehId === vehId ? state.fix : null;
}
