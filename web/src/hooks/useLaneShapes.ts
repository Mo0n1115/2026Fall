import { useEffect, useMemo, useRef, useState } from 'react';
import { laneSegments, withShapes } from '../domain/laneShape';
import type { LatLng, Route } from '../domain/types';

/**
 * The routes with real track / road geometry for drawing. One request for all segments on screen;
 * answers are kept in memory so the same ride is not asked twice. Until then (or if it fails) the
 * stop-to-stop lines are shown.
 */
export function useLaneShapes(apiBase: string, routes: Route[], first: string[] = []): Route[] {
  const cache = useRef(new Map<string, LatLng[][]>());
  // Asked but not answered yet: a second ask (e.g. guidance starting) must not spend another call.
  const pending = useRef(new Set<string>());
  const [version, setVersion] = useState(0);
  const wanted = laneSegments(routes, first).join('@');
  useEffect(() => {
    const missing = wanted.split('@').filter((s) => s && !cache.current.has(s) && !pending.current.has(s));
    if (!apiBase || !missing.length) return;
    missing.forEach((s) => pending.current.add(s));
    fetch(`${apiBase}/lane?obj=${missing.join('@')}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { lanes: LatLng[][][] }) : null))
      .then((body) => {
        if (!body?.lanes.length) return;
        body.lanes.forEach((shape, i) => missing[i] && cache.current.set(missing[i], shape));
        setVersion((v) => v + 1);
      })
      .catch(() => {})
      .finally(() => missing.forEach((s) => pending.current.delete(s)));
  }, [apiBase, wanted]);
  // `version` marks that the cache changed.
  return useMemo(() => withShapes(routes, cache.current), [routes, version]);
}
