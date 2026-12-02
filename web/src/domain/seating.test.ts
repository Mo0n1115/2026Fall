import { describe, expect, it } from 'vitest';
import { bestCar, rankCars } from './seating';
import type { CarOccupancy } from './types';

const car = (n: number, occupied: number, standing: number): CarOccupancy => ({
  car: n, door: `${n}-2`, generalSeats: 42, occupiedGeneralSeats: occupied, standing,
});

describe('seating', () => {
  it('ranks by free general seats, then fewer standing', () => {
    const ranked = rankCars([car(1, 40, 2), car(2, 35, 9), car(3, 35, 4)]);
    expect(ranked.map((c) => c.car)).toEqual([3, 2, 1]);
    expect(ranked[0]?.freeSeats).toBe(7);
  });
  it('drops invalid rows instead of guessing', () => {
    expect(rankCars(null)).toEqual([]);
    expect(rankCars([{ ...car(1, 50, 0) }, { ...car(2, 1, 0), door: '2번' }])).toEqual([]);
  });
  it('does not recommend a car when no general seat is free', () => {
    expect(bestCar([car(1, 42, 0), car(2, 42, 3)])).toBeNull();
  });
});
