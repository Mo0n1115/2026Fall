import { describe, expect, it } from 'vitest';
import { restAt, rubberband } from './sheetSnap';

const stops = { folded: 100, mid: 400, auto: 400, full: 700 };

describe('restAt', () => {
  it('stays where it is let go', () => {
    expect(restAt(300, 0, stops)).toEqual({ detent: 'mid', height: 300, own: 300 });
    expect(restAt(560, 0, stops)).toEqual({ detent: 'mid', height: 560, own: 560 });
    expect(restAt(300, 200, stops).height).toBe(310);
    expect(restAt(300, 800, stops).height).toBe(340);
  });
  it('goes back to the automatic height near it', () => expect(restAt(408, 0, { ...stops, mid: 300 })).toEqual({ detent: 'mid', height: 400, own: null }));
  it('folds or opens fully close to the ends', () => {
    expect(restAt(150, 0, stops).detent).toBe('folded');
    expect(restAt(690, 0, stops).detent).toBe('full');
  });
  it('rests at a short automatic height rather than folding', () => expect(restAt(150, 0, { ...stops, mid: 150, auto: 150 }).detent).toBe('mid'));
  it('takes a flick to the next stop in its direction, never back', () => {
    expect(restAt(420, 2000, stops)).toEqual({ detent: 'full', height: 700 });
    expect(restAt(380, -2500, stops).detent).toBe('folded');
    expect(restAt(420, 1050, stops).detent).toBe('full');
    expect(restAt(700, 1200, stops).detent).toBe('full');
  });
  it('flicks to the height the user has set', () => expect(restAt(180, 1200, { ...stops, mid: 300 })).toEqual({ detent: 'mid', height: 300 }));
});

describe('rubberband', () => {
  it('resists past either end', () => {
    expect(rubberband(800, 60, 700)).toBeGreaterThan(700);
    expect(rubberband(800, 60, 700)).toBeLessThan(800);
    expect(rubberband(20, 60, 700)).toBeGreaterThan(20);
    expect(rubberband(300, 60, 700)).toBe(300);
  });
});
