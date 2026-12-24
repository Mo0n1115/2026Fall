import { describe, expect, it } from 'vitest';
import { rubberband, snapDetent } from './sheetSnap';

const points = { folded: 60, mid: 400, full: 700 };

describe('snapDetent', () => {
  it('rests at the nearest stop when released still', () => expect(snapDetent(380, 0, points)).toBe('mid'));
  it('follows a flick past the nearest stop', () => {
    expect(snapDetent(420, 2000, points)).toBe('full');
    expect(snapDetent(380, -2500, points)).toBe('folded');
  });
  it('resists past either end', () => {
    expect(rubberband(800, 60, 700)).toBeGreaterThan(700);
    expect(rubberband(800, 60, 700)).toBeLessThan(800);
    expect(rubberband(20, 60, 700)).toBeGreaterThan(20);
    expect(rubberband(300, 60, 700)).toBe(300);
  });
});
