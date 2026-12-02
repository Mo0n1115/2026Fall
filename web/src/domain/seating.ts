import type { CarOccupancy } from './types';

export interface RankedCar extends CarOccupancy {
  freeSeats: number;
}

const valid = (c: CarOccupancy) =>
  Number.isInteger(c.car) &&
  c.car > 0 &&
  /^\d+-\d+$/.test(c.door) &&
  [c.generalSeats, c.occupiedGeneralSeats, c.standing].every((n) => Number.isInteger(n) && n >= 0) &&
  c.generalSeats > 0 &&
  c.occupiedGeneralSeats <= c.generalSeats;

/**
 * Rank cars for a general passenger: most free general seats, then fewest standing.
 * Priority / pregnancy seats are deliberately not part of the input.
 * Invalid rows are dropped rather than guessed.
 */
export function rankCars(cars: CarOccupancy[] | null | undefined): RankedCar[] {
  if (!Array.isArray(cars)) return [];
  return cars
    .filter(valid)
    .map((c) => ({ ...c, freeSeats: c.generalSeats - c.occupiedGeneralSeats }))
    .sort((a, b) => b.freeSeats - a.freeSeats || a.standing - b.standing || a.car - b.car);
}

/** The top car, only if it actually has a free general seat. */
export function bestCar(cars: CarOccupancy[] | null | undefined): RankedCar | null {
  const top = rankCars(cars)[0];
  return top && top.freeSeats > 0 ? top : null;
}
