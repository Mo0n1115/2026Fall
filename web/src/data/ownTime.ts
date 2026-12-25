const CLOCK_OFF_MS = 3_000;

/**
 * An answer with its times moved onto this device's clock. They are the server's, so on a device whose
 * clock is off they would always look old, or yet to come.
 */
export function inOwnTime<T>(body: T, now = Date.now()): T {
  const b = body as { observedAt?: number; trains?: { receivedAt: number | null }[] };
  const off = typeof b.observedAt === 'number' ? now - b.observedAt : 0;
  if (Math.abs(off) < CLOCK_OFF_MS) return body;
  return { ...body, observedAt: b.observedAt! + off, ...(b.trains ? { trains: b.trains.map((t) => ({ ...t, receivedAt: t.receivedAt === null ? null : t.receivedAt + off })) } : {}) };
}
