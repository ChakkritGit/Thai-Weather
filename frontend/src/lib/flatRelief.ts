import { BEARING, PITCH, exaggeration } from './map3d';
import { march, type March, type MarchJob } from './reliefMarch';

/**
 * The 3D map where there is no WebGL (lib/flatMap.ts; the owner's iPhone in Lockdown Mode). The flat scene is painted
 * turned by BEARING, the baked heights beside it (scripts/terrain), and lib/reliefMarch.ts raises one over the other in
 * a worker. While a finger moves the map the last picture is moved and scaled with it; a sharp one follows at rest.
 */
const HEIGHTS = '/terrain/v1/heights.webp';
const SHADE = '/terrain/v1/shade.webp';
/** Where the two pictures lie, in zoom-0 world units, and the metres of a white pixel (scripts/terrain/build.mjs). */
export const PLACE = { x: 392, y: 224, w: 17, h: 26 };
const TOP = 3400;
/** Thailand stands on this many metres: its plain, not the sea, keeps the flat map's place. */
const PLINTH = 700;
/** What is drawn beyond each edge of the screen, so that a short pan uncovers no gap. */
const MARGIN = 0.12;
const SMALL = 32;

const RAD = Math.PI / 180;
const COS = Math.cos(-BEARING * RAD);
const SIN = Math.sin(-BEARING * RAD);
const SQUASH = Math.cos(PITCH * RAD);
const RISE = Math.sin(PITCH * RAD);

export interface View {
  cx: number;
  cy: number;
  z: number;
  w: number;
  h: number;
  /** where the centre sits on the screen */
  ox: number;
  oy: number;
}

type Matrix = [number, number, number, number, number, number];
type Paint = (ctx: CanvasRenderingContext2D, world: Matrix, width: number, height: number, scale: number, turn: number, shade: CanvasImageSource, z: number) => void;

const image = async (url: string) => {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
};
const FULL = 128;
/** A picture and its three halvings, each from the one before. */
const halves = (img: HTMLImageElement) => {
  const out: CanvasImageSource[] = [img];
  for (let px = FULL / 2; px >= 16; px /= 2) {
    const c = document.createElement('canvas');
    c.width = PLACE.w * px;
    c.height = PLACE.h * px;
    c.getContext('2d', { willReadFrequently: true })!.drawImage(out[out.length - 1], 0, 0, c.width, c.height);
    out.push(c);
  }
  return out;
};
const same = (a: View, b: View) => a.cx === b.cx && a.cy === b.cy && a.z === b.z && a.w === b.w && a.h === b.h;

export class FlatRelief {
  readonly canvas = document.createElement('canvas');
  private readonly flat = document.createElement('canvas');
  private readonly ground = document.createElement('canvas');
  /** each picture at 128, 64, 32 and 16 px a world unit: drawn much smaller than it is, a peak turns to a needle */
  private art: { heights: CanvasImageSource[]; shade: CanvasImageSource[] } | null = null;
  /** the heights at SMALL px a world unit, for placing markers */
  private small: Uint8ClampedArray | null = null;
  private worker: Worker | null = null;
  private shown: { view: View; rows: Uint16Array; w: number; h: number; q: number; x0: number; y0: number; vy: number } | null = null;
  private busy = false;
  private last: Promise<unknown> = Promise.resolve();
  private next: { view: View; q: number } | null = null;
  private gone = false;

  constructor(
    private readonly paint: Paint,
    private readonly onShown: () => void,
  ) {
    Object.assign(this.canvas.style, { position: 'absolute', display: 'block', pointerEvents: 'none', opacity: '0', transition: 'opacity 0.45s ease' });
    try {
      this.worker = new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onerror = () => {
        this.worker = null;
        this.busy = false;
      };
    } catch {
      this.worker = null; // drawn on the page instead
    }
  }

  async load() {
    const [heights, shade] = await Promise.all([image(HEIGHTS), image(SHADE)]);
    this.art = { heights: halves(heights), shade: halves(shade) };
    const c = this.art.heights[2] as HTMLCanvasElement;
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    this.small = new Uint8ClampedArray(c.width * c.height).map((_, i) => data[i * 4]);
  }

  remove() {
    this.gone = true;
    this.worker?.terminate();
    this.canvas.remove();
  }

  /** Screen pixels for a metre of height. */
  private lift(z: number) {
    const metres = (40075016 * Math.cos(13 * RAD)) / (512 * 2 ** z);
    return (RISE * exaggeration(z)) / metres;
  }

  private height(x: number, y: number) {
    const u = Math.floor((x - PLACE.x) * SMALL);
    const v = Math.floor((y - PLACE.y) * SMALL);
    if (!this.small || u < 0 || v < 0 || u >= PLACE.w * SMALL || v >= PLACE.h * SMALL) return 0;
    return (this.small[v * PLACE.w * SMALL + u] / 255) * TOP;
  }

  /** World units to the screen, standing on the relief. */
  project(o: View, x: number, y: number) {
    const k = 2 ** o.z;
    const dx = (x - o.cx) * k;
    const dy = (y - o.cy) * k;
    return { x: o.ox + dx * COS - dy * SIN, y: o.oy + (dx * SIN + dy * COS) * SQUASH - (this.height(x, y) - PLINTH) * this.lift(o.z) };
  }

  /** A step on the screen as a step on the ground, in world units. */
  step(z: number, x: number, y: number): [number, number] {
    const k = 2 ** z;
    const v = y / SQUASH;
    return [(x * COS + v * SIN) / k, (-x * SIN + v * COS) / k];
  }

  /** The place under a point of the screen: what the picture shows there, else the plain. */
  pick(o: View, x: number, y: number): [number, number] {
    const s = this.shown;
    if (s && same(s.view, o)) {
      const px = Math.round((x - s.x0) * s.q);
      const py = Math.round((y - s.y0) * s.q);
      const row = px >= 0 && py >= 0 && px < s.w && py < s.h ? s.rows[py * s.w + px] : 65535;
      if (row !== 65535) {
        const [dx, dy] = this.step(o.z, x - o.ox, (s.vy + row / s.q) * SQUASH);
        return [o.cx + dx, o.cy + dy];
      }
    }
    const [dx, dy] = this.step(o.z, x - o.ox, y - o.oy);
    return [o.cx + dx, o.cy + dy];
  }

  /** Shows `view`: the last picture moved into place now, a new one when it is drawn. */
  show(view: View, q: number, again: boolean) {
    this.follow(view);
    if (!this.art || (!again && this.shown && same(this.shown.view, view) && this.shown.q >= q)) return;
    this.next = { view, q };
    void this.run();
  }

  private follow(o: View) {
    const s = this.shown;
    if (!s) return;
    const k = 2 ** o.z;
    const dx = (s.view.cx - o.cx) * k;
    const dy = (s.view.cy - o.cy) * k;
    const x = o.ox - s.view.ox + dx * COS - dy * SIN;
    const y = o.oy - s.view.oy + (dx * SIN + dy * COS) * SQUASH;
    this.canvas.style.transform = `translate(${x}px,${y}px) scale(${2 ** (o.z - s.view.z)})`;
  }

  private async run() {
    if (this.busy || !this.next || !this.art) return;
    const { view: o, q } = this.next;
    this.next = null;
    this.busy = true;
    const x0 = -Math.round(o.w * MARGIN);
    const y0 = -Math.round(o.h * MARGIN);
    const done = await this.render(o, q, x0, y0);
    this.busy = false;
    if (this.gone) return;
    if (done) {
      const { w, h, vy } = done;
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvas.getContext('2d')!.putImageData(new ImageData(done.pixels, w, h), 0, 0);
      Object.assign(this.canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${w / q}px`, height: `${h / q}px`, transformOrigin: `${o.ox - x0}px ${o.oy - y0}px`, opacity: '1' });
      this.shown = { view: o, rows: done.rows, w, h, q, x0, y0, vy };
      this.onShown();
    }
    void this.run();
  }

  /** `view` as a picture of its own, for sharing. */
  async still(view: View, q: number): Promise<HTMLCanvasElement> {
    const done = (await this.render(view, q, 0, 0)) ?? (await this.render(view, q, 0, 0));
    if (!done) throw new Error('relief not drawn');
    const canvas = document.createElement('canvas');
    canvas.width = done.w;
    canvas.height = done.h;
    canvas.getContext('2d')!.putImageData(new ImageData(done.pixels, done.w, done.h), 0, 0);
    return canvas;
  }

  /** `o` from (x0, y0) to as far beyond the other two edges, at `q` pixels a CSS pixel; null when the worker failed. */
  private async render(o: View, q: number, x0: number, y0: number) {
    const lift = this.lift(o.z);
    const w = Math.round((o.w - 2 * x0) * q);
    const h = Math.round((o.h - 2 * y0) * q);
    // the flat rows that can show: from the far edge, sunk by the plinth, to the foot of a peak below the near edge
    const vy = (y0 - o.oy - PLINTH * lift) / SQUASH;
    const end = (o.h - y0 - o.oy + Math.min(o.h * 0.4, (TOP - PLINTH) * lift)) / SQUASH;
    const fh = Math.min(65000, Math.ceil((end - vy) * q));
    const k = 2 ** o.z * q;
    const a = k * COS;
    const b = k * SIN;
    const world: Matrix = [a, b, -b, a, (o.ox - x0) * q - a * o.cx + b * o.cy, -vy * q - b * o.cx - a * o.cy];

    const read = (c: HTMLCanvasElement, draw: (ctx: CanvasRenderingContext2D) => void) => {
      if (c.width !== w || c.height !== fh) {
        c.width = w;
        c.height = fh;
      }
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      draw(ctx);
      return ctx.getImageData(0, 0, w, fh).data;
    };
    const size = Math.min(3, Math.max(0, Math.ceil(Math.log2(FULL / (k * 0.8)))));
    const art = this.art!.heights[size];
    const color = read(this.flat, (ctx) => this.paint(ctx, world, w, fh, q, -BEARING, this.art!.shade[size], o.z));
    const heights = read(this.ground, (ctx) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, fh);
      ctx.setTransform(...world);
      ctx.drawImage(art, PLACE.x, PLACE.y, PLACE.w, PLACE.h);
    });
    const done = await this.draw({ color, heights, w, fh, h, y0: (vy * SQUASH + o.oy - y0 + PLINTH * lift) * q, squash: SQUASH, lift: (TOP / 255) * lift * q, wall: Math.ceil(Math.max(3, 0.55 * PLINTH * lift * q)) });
    return done && { ...done, w, h, vy };
  }

  /** One picture at a time: the worker answers in turn, and a still may be asked for while the map is drawn. */
  private draw(job: MarchJob): Promise<March | null> {
    const turn = this.last.then(() => this.send(job));
    this.last = turn;
    return turn;
  }

  private send(job: MarchJob): Promise<March | null> {
    const w = this.worker;
    if (!w) return Promise.resolve(march(job));
    return new Promise((resolve) => {
      w.onmessage = ({ data }: MessageEvent<March>) => resolve(data);
      w.onerror = () => {
        this.worker = null; // the next picture is drawn on the page
        resolve(null);
      };
      w.postMessage(job, [job.color.buffer, job.heights.buffer]);
    });
  }
}
