/**
 * Paints a grid layer off the main thread (lib/gridPaint.ts): the pixel loop of `renderGrid` over the ~1.3 million
 * pixels of the 2.2 km raster, then the PNG the map's image sources load, or a bitmap for the radar's canvas.
 * Playing the timeline repaints every 650 ms, which stuttered the page while this ran on the main thread.
 */
import { renderGrid } from './render';
import type { GridJob, GridDone } from './gridPaint';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<GridJob>) => void) | null;
  postMessage: (message: GridDone, transfer?: Transferable[]) => void;
};

scope.onmessage = async ({ data }) => {
  const { id, raster, codes, grid, lut, opts, as } = data;
  try {
    const canvas = new OffscreenCanvas(raster.width, raster.height);
    renderGrid(canvas.getContext('2d')!, raster, codes, grid, lut, opts);
    if (as === 'bitmap') {
      const bitmap = canvas.transferToImageBitmap();
      scope.postMessage({ id, bitmap }, [bitmap]);
    } else {
      scope.postMessage({ id, png: await canvas.convertToBlob({ type: 'image/png' }) });
    }
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
