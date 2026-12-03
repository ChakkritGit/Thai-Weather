import { describe, expect, it } from 'vitest';
import { evaluate } from './flatMap';

describe('flatMap style expressions', () => {
  it('interpolates on zoom and clamps outside the stops', () => {
    const width = ['interpolate', ['linear'], ['zoom'], 5, 0.4, 9, 1.2];
    expect(evaluate(width, 4)).toBe(0.4);
    expect(evaluate(width, 7)).toBeCloseTo(0.8);
    expect(evaluate(width, 12)).toBe(1.2);
  });

  it('reads feature properties and feature state', () => {
    const hover = ['case', ['boolean', ['feature-state', 'hover'], false], 2, 0];
    expect(evaluate(hover, 6, {}, { hover: true })).toBe(2);
    expect(evaluate(hover, 6, {}, {})).toBe(0);
    expect(evaluate(['+', ['get', 'dir'], 180], 6, { dir: 45 })).toBe(225);
    expect(evaluate(['!=', ['get', 'code'], 'THA'], 6, { code: 'LAO' })).toBe(true);
  });

  it('passes literals through', () => {
    expect(evaluate('#fff', 6)).toBe('#fff');
    expect(evaluate([1, 2], 6)).toEqual([1, 2]);
  });
});
