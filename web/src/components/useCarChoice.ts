import { useEffect, useState } from 'react';
import { canClaim, claimFor, eligibleCars, type CarChoice, type CarClaim } from '../domain/carCrowding';
import type { TransitLeg } from '../domain/types';

const WAIT_MS = 1500;
/** One claim per platform and time in this tab, so looking again neither counts twice nor changes the car. */
const claims = new Map<string, Promise<number | null>>();

function claim(apiBase: string, key: string, body: CarClaim): Promise<number | null> {
  let hit = claims.get(key);
  if (!hit) {
    const slot = `teum:car:${key}`;
    hit = (async () => {
      try {
        const kept = Number(sessionStorage.getItem(slot));
        if (kept) return kept;
      } catch {
        /* asked below */
      }
      if (!canClaim(body, Date.now())) return null;
      try {
        const res = await fetch(`${apiBase}/car`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(WAIT_MS),
        });
        const car = res.ok ? ((await res.json()) as { car?: unknown }).car : null;
        if (typeof car !== 'number') return null;
        try {
          sessionStorage.setItem(slot, String(car));
        } catch {
          /* kept in memory */
        }
        return car;
      } catch {
        return null; // the plain recommendation stays
      }
    })();
    claims.set(key, hit);
  }
  return hit;
}

/** The car to recommend: the emptiest, or another good one when many people were pointed to that. */
export function useCarChoice(apiBase: string | null, leg: TransitLeg): { choice: CarChoice | null; shared: boolean; waiting: boolean } {
  const cars = leg.carLoads ? eligibleCars(leg.carLoads, leg.fastDoor) : [];
  const body = apiBase ? claimFor(leg, cars) : null;
  const key = body && `${body.station}|${body.way}|${body.slot}`;
  const [answer, setAnswer] = useState<{ key: string; car: number | null } | null>(null);
  useEffect(() => {
    if (!apiBase || !body || !key) return;
    let live = true;
    void claim(apiBase, key, body).then((car) => live && setAnswer({ key, car }));
    return () => {
      live = false;
    };
    // The key stands for the body.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, key]);
  const first = cars[0] ?? null;
  const given = answer && answer.key === key ? cars.find((c) => c.car === answer.car) : undefined;
  return { choice: given ?? first, shared: !!given && given.car !== first?.car, waiting: !!key && answer?.key !== key };
}
