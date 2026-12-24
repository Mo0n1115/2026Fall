import { describe, expect, it } from 'vitest';
import { clampPad, shouldFit } from './mapTypes';

describe('shouldFit', () => {
  it('keeps a map the user moved until there is something new to show', () => {
    const memory = { key: '', touched: false };
    expect(shouldFit(memory, 'a', false)).toBe(true);
    memory.touched = true;
    expect(shouldFit(memory, 'a', false)).toBe(false);
    expect(shouldFit(memory, 'b', false)).toBe(true);
    expect(shouldFit(memory, 'b', true)).toBe(false);
  });
  it('leaves room to frame into', () => expect(clampPad(300, 400)).toBe(140));
});
