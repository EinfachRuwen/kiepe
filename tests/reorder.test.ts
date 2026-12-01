import { describe, it, expect } from 'vitest';
import { moveId, sameOrder } from '../web/src/lib/reorder';

describe('Drag & Drop: Reihenfolge', () => {
  it('verschiebt nach vorn und nach hinten', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'd', 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
  });
  it('bleibt in den Grenzen und ignoriert Unbekanntes', () => {
    expect(moveId(['a', 'b'], 'a', -3)).toEqual(['a', 'b']);
    expect(moveId(['a', 'b'], 'a', 9)).toEqual(['b', 'a']);
    expect(moveId(['a', 'b'], 'x', 0)).toEqual(['a', 'b']);
    expect(sameOrder(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOrder(['a', 'b'], ['b', 'a'])).toBe(false);
  });
});
