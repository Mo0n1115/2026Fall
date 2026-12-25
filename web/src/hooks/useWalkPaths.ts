import { useEffect, useMemo, useRef, useState } from 'react';
import type { Route } from '../domain/types';
import { inGroups, walkRequests, type WalkPath } from '../domain/walk';

export type WalkState = { status: 'idle' | 'loading' | 'done' | 'failed'; paths: Map<number, WalkPath>; missing: boolean };
const NO_PATHS = new Map<number, WalkPath>();
/** Tapping through route cards should not spend a call on each. */
const SETTLE_MS = 400;

/**
 * Street geometry for the selected route. One call per set of walking ends (two when waypoints make
 * more than five of them), shared by the results screen and guidance. A failure is not retried until the next search (`generation`).
 */
export function useWalkPaths(apiBase: string, route: Route | null, generation: number): WalkState {
  const wanted = apiBase && route ? walkRequests(route) : [];
  const key = wanted.map((w) => [w.from[1], w.from[0], w.to[1], w.to[0]].join(',')).join('@');
  const legs = wanted.map((w) => w.legIndex).join();
  const cache = useRef(new Map<string, (WalkPath | null)[]>());
  const pending = useRef(new Set<string>());
  const failed = useRef(new Set<string>());
  const [version, setVersion] = useState(0);
  const failKey = `${generation}|${key}`;

  useEffect(() => {
    if (!key || cache.current.has(key) || pending.current.has(key) || failed.current.has(failKey)) return;
    const timer = setTimeout(() => {
      pending.current.add(key);
      void Promise.all(
        inGroups(key.split('@')).map((group) =>
          fetch(`${apiBase}/walk?loc=${group.join('@')}`)
            .then(async (res) => (res.ok ? ((await res.json()) as { paths: ({ ok: boolean } & WalkPath)[] }).paths : []))
            .catch(() => [])
            // A part that failed must not shift the others onto the wrong walks.
            .then((paths) => group.map((_, i): WalkPath | null => (paths[i]?.ok ? { points: paths[i].points, crossings: paths[i].crossings } : null))),
        ),
      )
        .then((parts) => {
          const paths = parts.flat();
          if (paths.some(Boolean)) cache.current.set(key, paths);
          else failed.current.add(failKey);
        })
        .finally(() => {
          pending.current.delete(key);
          setVersion((v) => v + 1);
        });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [apiBase, key, failKey]);

  // Stable while the answer is: the map redraws when `paths` changes. `version` marks cache changes.
  return useMemo(() => {
    if (!key) return { status: 'idle', paths: NO_PATHS, missing: false };
    const hit = cache.current.get(key);
    if (!hit) {
      const gaveUp = failed.current.has(failKey);
      return { status: gaveUp ? 'failed' : 'loading', paths: NO_PATHS, missing: gaveUp };
    }
    const paths = new Map<number, WalkPath>();
    legs.split(',').forEach((leg, i) => hit[i] && paths.set(Number(leg), hit[i]!));
    return { status: 'done', paths, missing: paths.size < hit.length };
  }, [key, legs, failKey, version]);
}
