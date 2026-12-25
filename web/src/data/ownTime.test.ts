import { expect, it } from 'vitest';
import { inOwnTime } from './ownTime';

it('moves server times onto a device clock that is off, and leaves a good one alone', () => {
  const body = { observedAt: 100_000, trains: [{ receivedAt: 90_000 }, { receivedAt: null }] };
  expect(inOwnTime(body, 700_000)).toEqual({ observedAt: 700_000, trains: [{ receivedAt: 690_000 }, { receivedAt: null }] });
  expect(inOwnTime(body, 101_000)).toBe(body);
});
