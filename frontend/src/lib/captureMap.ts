import type { Map as MLMap } from 'maplibre-gl';
import { FlatMap } from './flatMap';

export interface Capture {
  canvas: CanvasImageSource;
  /** where the place is on it */
  x: number;
  y: number;
}

/** Pixels to a CSS pixel of the still: a phone's width across it, so that lines and grid keep the size they have there. */
const PHONE = 360;
/** The place's height on the still: above the middle, clear of the figures. */
const DOWN = 0.43;

let last: Promise<unknown> = Promise.resolve();

/** A still of the map around a place, `width` x `height` pixels, in the look (layer, hour, theme, 2D or 3D) it has now. */
export function captureMap(...args: Parameters<typeof capture>): Promise<Capture> {
  // one at a time: a second one would take the first one's camera for the reader's
  const mine = last.then(() => capture(...args));
  last = mine.catch(() => {});
  return mine;
}

async function capture(map: MLMap, at: { lat: number; lon: number }, zoom: number, width: number, height: number): Promise<Capture> {
  const flat: unknown = map;
  if (flat instanceof FlatMap) return flat.still({ lng: at.lon, lat: at.lat }, zoom, width, height, width / PHONE, DOWN);

  // MapLibre draws only its own canvas: it goes to the place, sharp enough to cut the picture from, and back
  const box = map.getContainer();
  const [w, h] = [box.clientWidth, box.clientHeight];
  const view = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: map.getPadding() };
  const ratio = map.getPixelRatio();
  const q = Math.max(width / w, height / h);
  // the panels' glass is a layer of the map (components/MapGlass.tsx) and would leave its lenses on the picture
  const glass = map.getLayersOrder().filter((id) => map.getLayer(id)?.type === 'custom');
  const show = (on: boolean) => glass.forEach((id) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  try {
    map.stop();
    show(false);
    map.setPixelRatio(q);
    map.jumpTo({ center: [at.lon, at.lat], zoom: zoom + Math.log2(width / q / PHONE), padding: { left: 0, right: 0, top: 0, bottom: h * (1 - 2 * DOWN) } });
    await new Promise<void>((resolve) => {
      const late = setTimeout(resolve, 4000); // a tile that never comes must not hold the picture
      map.once('idle', () => {
        clearTimeout(late);
        resolve();
      });
    });
    const cut = { x: (w * q - width) / 2, y: (h * q - height) / 2 };
    // the drawing buffer is only there until the frame is shown: copy it as it is drawn
    await new Promise<void>((resolve) => {
      map.once('render', () => {
        const c = map.getCanvas();
        const k = c.width / w; // a device that caps the canvas gives fewer pixels than asked
        out.getContext('2d')!.drawImage(c, (cut.x / q) * k, (cut.y / q) * k, (width / q) * k, (height / q) * k, 0, 0, width, height);
        resolve();
      });
      map.triggerRepaint();
    });
    const p = map.project([at.lon, at.lat]);
    return { canvas: out, x: p.x * q - cut.x, y: p.y * q - cut.y };
  } finally {
    show(true);
    map.setPixelRatio(ratio);
    map.jumpTo(view);
  }
}
