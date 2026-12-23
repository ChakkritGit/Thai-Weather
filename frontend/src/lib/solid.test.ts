import { describe, expect, it } from 'vitest';
import { box, ribbon } from './solid';

describe('ribbon', () => {
  it('keeps the front edge on the given points', () => {
    const [face] = ribbon([[0, 50], [10, 50]], [8, 6]);
    expect(face).toEqual({ shade: 's0', d: 'M0.0,50.0L10.0,50.0l8,-6L8.0,44.0Z' });
  });
  it('is lit where it falls to the left, dark where it falls to the right, and shows its lower side when steep', () => {
    const shade = (y: number) => ribbon([[0, 50], [10, y]], [8, 6])[0].shade;
    expect([shade(43), shade(50), shade(57), shade(90), shade(10)]).toEqual(['s2', 's0', 's-2', 's-2', 'under']);
  });
  it('joins neighbours of one shade and leaves a gap where a value is missing', () => {
    expect(ribbon([[0, 50], [10, 50], [20, 50]], [8, 6])).toHaveLength(1);
    expect(ribbon([[0, 50], [10, NaN], [20, 50]], [8, 6])).toHaveLength(0);
  });
});

it('a box has its front exactly between foot and top', () => {
  expect(box(10, 4, 100, 60, [3, 2])[2]).toEqual({ shade: 'front', d: 'M10,100V60H14V100Z' });
});
