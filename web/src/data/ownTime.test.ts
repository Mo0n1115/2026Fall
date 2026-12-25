import { expect, it } from 'vitest';
import { inOwnTime } from './ownTime';

const body = { observedAt: 100_000, trains: [{ receivedAt: 90_000 }, { receivedAt: null }] };
it('moves server times onto a device clock that is off, and leaves a good one alone', () => {
  expect(inOwnTime(body, 700_000, 701_000)).toEqual({ observedAt: 700_000, trains: [{ receivedAt: 690_000 }, { receivedAt: null }] });
  expect(inOwnTime(body, 50_000, 51_000)).toMatchObject({ observedAt: 50_000 });
  expect(inOwnTime(body, 99_000, 101_000)).toBe(body);
});
it('keeps an answer old when the page was frozen while it came', () => {
  expect(inOwnTime(body, 99_000, 900_000)).toBe(body);
});
