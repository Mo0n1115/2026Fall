import { useEffect, useRef, useState } from 'react';
import type { Route } from '../domain/types';
import { walkRequests, type WalkPath } from '../domain/walk';

export type WalkState = { status: 'idle' | 'loading' | 'done' | 'failed'; paths: Map<number, WalkPath> };
const NONE: WalkState = { status: 'idle', paths: new Map() };

/**
 * Street geometry for the guided route: one request when guidance starts, kept per route so
 * restarting does not spend the ODsay quota again. Failures are not kept.
 */
export function useWalkPaths(apiBase: string, route: Route | null, enabled: boolean): WalkState {
  const [state, setState] = useState<WalkState>(NONE);
  const cache = useRef(new Map<string, Map<number, WalkPath>>());
  useEffect(() => {
    if (!enabled || !apiBase || !route) return setState(NONE);
    const wanted = walkRequests(route);
    const key = wanted.map((w) => `${w.from}>${w.to}`).join('|');
    const hit = cache.current.get(key);
    if (hit) return setState({ status: 'done', paths: hit });
    if (!wanted.length) return setState({ status: 'done', paths: new Map() });
    let live = true;
    setState({ status: 'loading', paths: new Map() });
    const loc = wanted.map((w) => [w.from[1], w.from[0], w.to[1], w.to[0]].join(',')).join('@');
    fetch(`${apiBase}/walk?loc=${loc}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { paths: ({ ok: boolean } & WalkPath)[] }) : null))
      .then((body) => {
        const paths = new Map<number, WalkPath>();
        body?.paths.forEach((p, i) => {
          if (p.ok && wanted[i]) paths.set(wanted[i].legIndex, { points: p.points, crossings: p.crossings });
        });
        if (paths.size) cache.current.set(key, paths);
        if (live) setState({ status: paths.size ? 'done' : 'failed', paths });
      })
      .catch(() => live && setState({ status: 'failed', paths: new Map() }));
    return () => {
      live = false;
    };
  }, [apiBase, route, enabled]);
  return state;
}
