import { useEffect, useState } from 'react';
import type { CrosswalkData } from '../domain/crosswalkSignal';
import type { LatLng } from '../domain/types';

let loading: Promise<CrosswalkData | null> | null = null;

/** Seoul's surveyed crosswalks, loaded once when first needed: undefined while loading, null on failure. */
export function useCrosswalks(enabled: boolean): CrosswalkData | null | undefined {
  const [data, setData] = useState<CrosswalkData | null>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loading ??= fetch(`${import.meta.env.BASE_URL}data/seoul-crosswalks.json`)
      .then(async (r) => {
        if (!r.ok) return null;
        const body = (await r.json()) as { points: LatLng[]; unlit?: LatLng[] };
        return { lit: body.points, unlit: body.unlit ?? [] };
      })
      .catch(() => null);
    void loading.then((d) => {
      if (!d) loading = null; // try again next time
      if (live) setData(d);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return data;
}
