import type { GridDesc } from './api';
import { renderGrid, type Raster, type RenderOptions } from './render';

/**
 * Grid layers painted by a worker (lib/grid.worker.ts), so playing the map's timeline no longer stutters the page:
 * `paintUrl` gives a PNG as an object URL for a MapLibre image source, `paintBitmap` a bitmap for a canvas source.
 * Without OffscreenCanvas (Safari before 16.4) or a worker that fails to start, the same painting runs here.
 */

export type GridJob = {
  id: number;
  raster: Raster;
  codes: Uint8Array;
  grid: GridDesc;
  lut: Uint8ClampedArray;
  opts: RenderOptions;
  as: 'png' | 'bitmap';
};
export type GridDone = { id: number; png?: Blob; bitmap?: ImageBitmap; error?: string };
type Paint = Omit<GridJob, 'id' | 'as'>;

let worker: Worker | null | undefined;
let lastId = 0;
const waiting = new Map<number, { resolve: (done: GridDone) => void; reject: (error: Error) => void }>();

function gridWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof OffscreenCanvas !== 'function' || !('convertToBlob' in OffscreenCanvas.prototype)) return null;
  try {
    const w = new Worker(new URL('./grid.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<GridDone>) => {
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) job?.reject(new Error(data.error));
      else job?.resolve(data);
    };
    // a worker that cannot start: what it holds fails, and every later paint runs on the main thread
    w.onerror = () => {
      worker = null;
      for (const job of waiting.values()) job.reject(new Error('grid worker failed'));
      waiting.clear();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

function inWorker(paint: Paint, as: GridJob['as']): Promise<GridDone> | null {
  const w = gridWorker();
  if (!w) return null;
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ ...paint, id, as } satisfies GridJob);
  });
}

function onPage(paint: Paint): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = paint.raster.width;
  canvas.height = paint.raster.height;
  renderGrid(canvas.getContext('2d')!, paint.raster, paint.codes, paint.grid, paint.lut, paint.opts);
  return canvas;
}

/** The layer as a PNG object URL; the caller revokes it once the map has moved on (`retire`). */
export async function paintUrl(paint: Paint): Promise<string> {
  // a worker that failed mid-way leaves this one to the main thread
  const done = await inWorker(paint, 'png')?.catch(() => null);
  const png = done?.png ?? (await new Promise<Blob | null>((resolve) => onPage(paint).toBlob(resolve, 'image/png')));
  if (!png) throw new Error('grid paint failed');
  return URL.createObjectURL(png);
}

/**
 * The layer drawn into `canvas` (the radar's canvas source), painted off the main thread where it can be; nothing is
 * drawn once `current` says a newer frame has taken over. True when it drew.
 */
export async function paintInto(canvas: HTMLCanvasElement, paint: Paint, current: () => boolean): Promise<boolean> {
  const done = await inWorker(paint, 'bitmap')?.catch(() => null);
  if (!current()) {
    done?.bitmap?.close();
    return false;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (done?.bitmap) {
    ctx.drawImage(done.bitmap, 0, 0);
    done.bitmap.close();
  } else {
    renderGrid(ctx, paint.raster, paint.codes, paint.grid, paint.lut, paint.opts);
  }
  return true;
}

/** Revokes a layer's previous URL a little after its successor went to the map, so a load still under way finishes. */
export function retire(url: string | null | undefined) {
  if (url?.startsWith('blob:')) window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
