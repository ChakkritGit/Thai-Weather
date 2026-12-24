import { describe, expect, it } from 'vitest';
import { box, curve, type Point } from './chart-shapes';

/** Every y the path goes through, sampled along its curves. */
function heights(d: string): number[] {
  const out: number[] = [];
  let from = 0;
  for (const [, kind, rest] of d.matchAll(/([MC])([^MCVHZ]+)/g)) {
    const n = rest.split(/[ ,]/).map(Number);
    const to = n[n.length - 1];
    if (kind === 'C') for (let t = 0; t <= 1; t += 0.05) out.push((1 - t) ** 3 * from + 3 * (1 - t) ** 2 * t * n[1] + 3 * (1 - t) * t ** 2 * n[3] + t ** 3 * to);
    from = to;
  }
  return out;
}

describe('curve', () => {
  it('goes through every value', () => {
    const d = curve([[0, 50], [10, 20], [20, 40]]);
    expect(d.startsWith('M0.0,50.0C')).toBe(true);
    expect(d).toContain(' 10.0,20.0C');
    expect(d.endsWith(' 20.0,40.0')).toBe(true);
  });
  it('never shows a peak that is not in the values', () => {
    // a sudden change between two level stretches, where a freer curve would swing past both
    const pts: Point[] = [80, 80, 80, 20, 20, 20, 60, 61, 60].map((y, i) => [i * 10, y]);
    expect(Math.min(...heights(curve(pts)))).toBeGreaterThanOrEqual(19.9);
    expect(Math.max(...heights(curve(pts)))).toBeLessThanOrEqual(80.1);
    expect(Math.min(...heights(curve(pts.slice(0, 3))))).toBeCloseTo(80, 5);
  });
  it('leaves a gap where a value is missing', () => {
    const d = curve([[0, 50], [10, 50], [20, NaN], [30, 40], [40, 40]]);
    expect(d.match(/M/g)).toHaveLength(2);
    expect(curve([[0, 50], [10, NaN], [20, 50]])).toBe('');
  });
  it('closes each stretch down to the floor', () => {
    expect(curve([[0, 50], [10, 50], [20, NaN], [30, 40], [40, 40]], 100).match(/V100\.0H(0|30)\.0Z/g)).toEqual(['V100.0H0.0Z', 'V100.0H30.0Z']);
  });
});

describe('box', () => {
  it('has its front exactly between foot and top', () => {
    expect(box(10, 4, 100, 60)[2]).toEqual({ shade: 'front', d: 'M10,100V60H14V100Z' });
  });
  it('is flat when it is low', () => {
    const depth = (y1: number) => Number(/l([\d.]+),/.exec(box(0, 20, 100, y1)[1].d)?.[1]);
    expect(depth(40)).toBe(9);
    expect(depth(98)).toBe(1);
  });
});
