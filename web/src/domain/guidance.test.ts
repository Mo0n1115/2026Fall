import { describe, expect, it } from 'vitest';
import { generateRoutes } from '../data/demo/demoProvider';
import { DEMO_PLACES } from '../data/demo/places';
import { buildSteps, initialTracker, matchFix, trackFix } from './guidance';
import type { Route } from './types';

const place = (id: string) => DEMO_PLACES.find((p) => p.id === id)!;
const departAt = new Date('2026-12-02T14:00:00+09:00').getTime();
const transferRoute = generateRoutes(place('seoul'), place('jamsil'), departAt).find((r) => r.id.endsWith('subway-transfer')) as Route;

describe('buildSteps', () => {
  it('turns legs into walk → board → ride → transfer → … → arrive', () => {
    const kinds = buildSteps(transferRoute).map((s) => s.kind);
    expect(kinds).toEqual(['walk', 'board', 'ride', 'transfer', 'board', 'ride', 'walk', 'arrive']);
  });
  it('mentions direction and exit for subway rides', () => {
    const steps = buildSteps(transferRoute);
    expect(steps[1]!.details[0]).toMatch(/방면/);
    expect(steps[2]!.details.join()).toMatch(/번 출구/);
  });
});

describe('GPS tracking', () => {
  const steps = buildSteps(transferRoute);
  const onLeg = (i: number) => transferRoute.legs[i]!.path[Math.floor(transferRoute.legs[i]!.path.length / 2)]!;

  it('reports low-accuracy fixes as uncertain, not off-route', () => {
    expect(matchFix(transferRoute, { position: [37.0, 126.0], accuracy: 500 }).status).toBe('uncertain');
  });

  it('suggests advancing only after consecutive agreeing fixes', () => {
    const fix = { position: onLeg(3), accuracy: 20 };
    const first = trackFix(transferRoute, steps, 0, initialTracker, fix);
    expect(first.advanceTo).toBeUndefined();
    const second = trackFix(transferRoute, steps, 0, first.tracker, fix);
    expect(steps[second.advanceTo!]).toMatchObject({ kind: 'ride', legIndex: 3 });
  });

  it('suggests boarding when the fix is at the boarding point', () => {
    const fix = { position: transferRoute.legs[1]!.from.position, accuracy: 10 };
    const t = trackFix(transferRoute, steps, 0, trackFix(transferRoute, steps, 0, initialTracker, fix).tracker, fix);
    expect(steps[t.advanceTo!]).toMatchObject({ kind: 'board', legIndex: 1 });
  });

  it('never moves guidance backwards', () => {
    const fix = { position: onLeg(0), accuracy: 20 };
    let t = trackFix(transferRoute, steps, 4, initialTracker, fix);
    t = trackFix(transferRoute, steps, 4, t.tracker, fix);
    expect(t.advanceTo).toBeUndefined();
  });

  it('flags off-route after repeated far fixes and detects arrival', () => {
    const far = { position: [37.7, 126.7] as const, accuracy: 15 };
    const a = trackFix(transferRoute, steps, 0, initialTracker, far);
    expect(a.offRoute).toBe(false);
    expect(trackFix(transferRoute, steps, 0, a.tracker, far).offRoute).toBe(true);
    expect(trackFix(transferRoute, steps, 6, initialTracker, { position: place('jamsil').position, accuracy: 10 }).arrived).toBe(true);
  });
});
