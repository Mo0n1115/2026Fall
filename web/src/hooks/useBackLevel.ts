import { useEffect, useRef } from 'react';

const levelOf = (state: unknown) => (state as { teum?: number } | null)?.teum ?? 0;

/**
 * Makes the phone's back button step out of a screen instead of leaving the app. `level` is how deep
 * the screen is (0 = first screen); going back calls `onBack` for the screen on show.
 */
export function useBackLevel(level: number, onBack: () => void) {
  const at = useRef(levelOf(window.history.state));
  const latest = useRef({ level, onBack });
  latest.current = { level, onBack };

  useEffect(() => {
    const pop = (e: PopStateEvent) => {
      at.current = levelOf(e.state);
      if (at.current < latest.current.level) latest.current.onBack();
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  // After every render: the screen may have changed without the back button, or not changed after it.
  useEffect(() => {
    while (at.current < level) window.history.pushState({ teum: ++at.current }, '');
    if (at.current > level) {
      const by = level - at.current;
      at.current = level;
      window.history.go(by);
    }
  });
}
