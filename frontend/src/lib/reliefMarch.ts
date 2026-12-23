/** The relief drawn in software (lib/flatRelief.ts); pure, so the worker, the page and the tests share it. */
export interface MarchJob {
  /** the flat scene and its heights, RGBA, `w` x `fh`; the heights are grey */
  color: Uint8ClampedArray;
  heights: Uint8ClampedArray;
  w: number;
  fh: number;
  /** rows of the picture */
  h: number;
  /** a flat row's place in the picture: y = y0 + row * squash - height * lift (height 0-255) */
  y0: number;
  squash: number;
  lift: number;
  /** a step taller than this many pixels is a cut face */
  wall: number;
}

export interface March {
  pixels: Uint8ClampedArray<ArrayBuffer>;
  /** the flat row seen at each pixel, for finding the place under a finger; 65535 = none */
  rows: Uint16Array<ArrayBuffer>;
}

/**
 * Looks at the scene from the south, leaning back: each column runs from its front row to its far one, and a row shows
 * where it stands higher than everything before it. Where one row stands far over the last, the side between them is a
 * cut face, drawn darker.
 */
export function march({ color, heights, w, fh, h, y0, squash, lift, wall }: MarchJob): March {
  const src = new Uint32Array(color.buffer, color.byteOffset, w * fh);
  const out = new Uint32Array(w * h);
  const rows = new Uint16Array(w * h).fill(65535);
  for (let x = 0; x < w; x++) {
    let top = h;
    for (let v = fh - 1, i = (fh - 1) * w + x; v >= 0 && top > 0; v--, i -= w) {
      const y = Math.ceil(y0 + v * squash - heights[i * 4] * lift);
      if (y >= top) continue;
      const from = y < 0 ? 0 : y;
      const c = src[i];
      let k = from * w + x;
      if (top - from <= wall) {
        for (let n = from; n < top; n++, k += w) {
          out[k] = c;
          rows[k] = v;
        }
      } else {
        // each channel at 5/8, alpha kept
        const dark = (((c & 0xfe00fe) >>> 1) + ((c & 0xf800f8) >>> 3)) | ((((c & 0xfe00) >>> 1) + ((c & 0xf800) >>> 3)) & 0xff00) | (c & 0xff000000);
        const lip = from + wall;
        for (let n = from; n < top; n++, k += w) {
          out[k] = n < lip ? c : dark;
          rows[k] = v;
        }
      }
      top = from;
    }
  }
  return { pixels: new Uint8ClampedArray(out.buffer), rows };
}
