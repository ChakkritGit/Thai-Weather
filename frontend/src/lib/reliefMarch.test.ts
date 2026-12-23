import { describe, expect, it } from 'vitest';
import { march } from './reliefMarch';

/** One column of flat rows (far to near): a colour and a height each. */
function column(cells: [number, number][], h: number, o: { y0?: number; squash?: number; lift?: number } = {}) {
  const color = new Uint8ClampedArray(cells.length * 4);
  const heights = new Uint8ClampedArray(cells.length * 4);
  cells.forEach(([c, z], i) => {
    color.set([c, c, c, 255], i * 4);
    heights[i * 4] = z;
  });
  const { pixels, rows } = march({ color, heights, w: 1, fh: cells.length, h, y0: 0, squash: 1, lift: 1, wall: 3, ...o });
  return { reds: Array.from({ length: h }, (_, i) => pixels[i * 4]), rows: [...rows] };
}

describe('march', () => {
  it('shows level ground as it is', () => {
    expect(column([[10, 0], [20, 0], [30, 0], [40, 0]], 4)).toEqual({ reds: [10, 20, 30, 40], rows: [0, 1, 2, 3] });
  });

  it('hides what stands behind a hill', () => {
    const { reds, rows } = column([[10, 0], [20, 0], [30, 0], [40, 2]], 4);
    expect(reds[0]).toBe(10);
    expect(rows.slice(1)).toEqual([3, 3, 3]);
  });

  it('draws the cut side of a tall edge darker than its top', () => {
    const { reds } = column([[80, 0], [80, 0], [80, 0], [80, 0], [80, 0], [80, 0], [80, 0], [80, 7]], 8);
    expect(reds[0]).toBe(80);
    expect(reds[7]).toBe(50);
  });

  it('leaves sky above the far row', () => {
    const { rows } = column([[10, 0], [20, 0]], 4, { y0: 2 });
    expect(rows).toEqual([65535, 65535, 0, 1]);
  });
});
