import { describe, expect, it } from 'vitest';
import { busAlongside, extendTrack, lookAtBuses, whereAt, type TrackPoint } from './busMatch';

const T = Date.parse('2026-12-25T19:58:00+09:00');
const M = 1 / 111_195; // a metre of latitude
/** Riding north at 8 m/s. */
const user = (s: number): [number, number] => [37.5 + 8 * s * M, 127];
const ride = (from: number, to: number) => {
  let t: TrackPoint[] = [];
  for (let s = from; s <= to; s += 2) t = extendTrack(t, { position: user(s), accuracy: 15, timestamp: T + s * 1000 });
  return t;
};
const row = (vehId: string, s: number, [lat, lng]: readonly [number, number]) => ({
  vehId,
  plainNo: `서울74사${vehId.slice(-4)}`,
  dataTm: new Date(T + s * 1000 + 9 * 3600_000).toISOString().slice(0, 19).replace(/\D/g, ''),
  gpsY: String(lat),
  gpsX: String(lng),
});
const look = (now: number, ...rows: object[]) => lookAtBuses(rows as Record<string, unknown>[], ride(now - 90, now))!;
const off = (s: number, metres: number): [number, number] => [user(s)[0] + metres * M, 127];

describe('whereAt', () => {
  it('places the user between two readings, and nowhere across a gap', () => {
    const t = ride(0, 60);
    expect(whereAt(t, T + 31_000)![0]).toBeCloseTo(user(31)[0], 6);
    expect(whereAt(t, T + 70_000)).toBeNull();
    expect(whereAt(t, T - 1)).toBeNull();
    const gap = extendTrack(ride(0, 10), { position: user(60), accuracy: 15, timestamp: T + 60_000 });
    expect(whereAt(gap, T + 30_000)).toBeNull();
    const still = extendTrack(ride(0, 10), { position: user(11), accuracy: 15, timestamp: T + 60_000 });
    expect(whereAt(still, T + 30_000)).not.toBeNull();
  });
  it('leaves out poor and repeated readings, and forgets old ones', () => {
    const t = ride(0, 400);
    expect(t[0]!.timestamp).toBeGreaterThanOrEqual(T + 400_000 - 182_000);
    expect(extendTrack(t, { position: user(402), accuracy: 80, timestamp: T + 402_000 })).toBe(t);
    expect(extendTrack(t, t.at(-1)!)).toBe(t);
  });
});

describe('busAlongside', () => {
  const mine = (s: number) => row('106061342', s, off(s, 40));
  it('finds the bus that stays with the user, however old its position is', () => {
    expect(busAlongside([look(100, mine(60)), look(160, mine(150))])).toEqual({ vehId: '106061342', plate: '서울74사1342' });
  });
  it('waits for a second look some way on', () => {
    expect(busAlongside([look(100, mine(95))])).toBeNull();
    expect(busAlongside([look(100, mine(95)), look(130, mine(125))])).toBeNull(); // 240 m
  });
  it('is not misled by a bus going the other way', () => {
    const back = row('106000002', 95, off(95, 0)), gone = row('106000002', 155, off(155, -900));
    expect(busAlongside([look(100, mine(95), back), look(160, mine(155), gone)])?.vehId).toBe('106061342');
    expect(busAlongside([look(100, back), look(160, gone)])).toBeNull();
  });
  it('does not choose between two buses in a row', () => {
    const next = (s: number) => row('106000003', s, off(s, -180));
    expect(busAlongside([look(100, mine(95), next(95)), look(160, mine(155), next(155))])).toBeNull();
  });
  it('is not put off by a look taken at the stop, before the bus came', () => {
    const coming = row('106061342', 55, off(55, -600));
    expect(busAlongside([look(60, coming), look(100, mine(95)), look(160, mine(155))])?.vehId).toBe('106061342');
    expect(busAlongside([look(60, coming), look(100, mine(95))])).toBeNull();
  });
  it('does not take a bus with an unusable report for one that is not there', () => {
    const next = row('106000003', 95, off(95, -180)), unknown = { ...next, dataTm: '' };
    expect(busAlongside([look(100, mine(95), next), look(160, mine(155), unknown)])).toBeNull();
    expect(busAlongside([look(100, mine(95), next), look(160, mine(155))])).toBeNull();
  });
  it('drops a bus that was elsewhere in between', () => {
    const away = row('106061342', 125, off(125, 600));
    expect(busAlongside([look(100, mine(95)), look(130, away), look(160, mine(155))])).toBeNull();
  });
});
