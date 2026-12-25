const CLOCK_OFF_MS = 3_000;

/**
 * An answer with its times moved onto this device's clock. They are the server's, so on a device whose
 * clock is off they would always look old, or yet to come. A good clock has the answer made between the
 * asking (`asked`) and now; a page frozen in between must not make an old answer look new.
 */
export function inOwnTime<T>(body: T, asked: number, now = Date.now()): T {
  const b = body as { observedAt?: number; trains?: { receivedAt: number | null }[] };
  if (typeof b.observedAt !== 'number' || (b.observedAt >= asked - CLOCK_OFF_MS && b.observedAt <= now + CLOCK_OFF_MS)) return body;
  // Not known when in between it was made: the earliest, so nothing looks newer than it is.
  const off = asked - b.observedAt;
  return { ...body, observedAt: asked, ...(b.trains ? { trains: b.trains.map((t) => ({ ...t, receivedAt: t.receivedAt === null ? null : t.receivedAt + off })) } : {}) };
}
