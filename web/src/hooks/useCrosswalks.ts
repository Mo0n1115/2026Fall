import { useEffect, useState } from 'react';
import type { LatLng } from '../domain/types';

let loading: Promise<LatLng[] | null> | null = null;

/** Seoul's surveyed crosswalks with a light, loaded once when first needed; null until then or on failure. */
export function useCrosswalks(enabled: boolean): LatLng[] | null {
  const [points, setPoints] = useState<LatLng[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loading ??= fetch(`${import.meta.env.BASE_URL}data/seoul-crosswalks.json`)
      .then(async (r) => (r.ok ? ((await r.json()) as { points: LatLng[] }).points : null))
      .catch(() => null);
    void loading.then((p) => {
      if (!p) loading = null; // try again next time
      if (live) setPoints(p);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return points;
}
