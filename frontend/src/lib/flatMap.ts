/**
 * A Canvas 2D stand-in for the MapLibre map where WebGL is missing (iOS Lockdown Mode turns it off). It takes the
 * sources, layers and calls WeatherMap and MapPage make, and draws the part of the style they use: background, fill,
 * line, raster and icon symbols, with zoom, property and feature-state expressions. Anything else is ignored, so a new
 * MapLibre call in those two files needs a counterpart here.
 */

import { FlatRelief, PLACE as SHADE_PLACE, type View } from './flatRelief';

type LngLat = { lng: number; lat: number };
type LngLatInput = [number, number] | LngLat | { lon: number; lat: number };
type Coords = [[number, number], [number, number], [number, number], [number, number]];
type Handler = (e: MapEvent) => void;
type Json = Record<string, unknown>;

export interface MapEvent {
  type: string;
  target: FlatMap;
  point?: { x: number; y: number };
  lngLat?: LngLat;
}

interface Feature {
  id?: string | number;
  properties: Json;
  /** polygons and lines, in zoom-0 world units (512 px around the globe) */
  path?: Path2D;
  /** points, same units */
  pt?: [number, number];
}

interface Source {
  type: 'geojson' | 'image' | 'canvas';
  features: Feature[];
  promoteId?: string;
  image?: CanvasImageSource;
  coords?: Coords;
}

interface Layer {
  id: string;
  type: string;
  source?: string;
  filter?: unknown;
  minzoom?: number;
  maxzoom?: number;
  paint: Json;
  layout: Json;
}

export interface Insets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FlatMapOptions {
  container: HTMLElement;
  style: { layers: { id: string; type: string; paint?: Json }[] };
  bounds: [number, number, number, number];
  fitBoundsOptions?: { padding?: number | Insets };
  maxBounds?: [[number, number], [number, number]];
  minZoom?: number;
  maxZoom?: number;
}

const WORLD = 512;
const TAP_SLOP_PX = 6;
const DOUBLE_TAP_MS = 300;

const mercX = (lon: number) => ((lon + 180) / 360) * WORLD;
const mercY = (lat: number) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * WORLD;
const lonOf = (x: number) => (x / WORLD) * 360 - 180;
const latOf = (y: number) => (360 / Math.PI) * Math.atan(Math.exp(Math.PI * (1 - (2 * y) / WORLD))) - 90;

function toLngLat(c: LngLatInput): LngLat {
  if (Array.isArray(c)) return { lng: c[0], lat: c[1] };
  return 'lng' in c ? c : { lng: c.lon, lat: c.lat };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The style-expression operators WeatherMap uses; unknown ones evaluate to undefined. */
export function evaluate(e: unknown, zoom: number, props: Json = {}, state: Json = {}): unknown {
  if (!Array.isArray(e) || typeof e[0] !== 'string') return e;
  const [op, ...a] = e as [string, ...unknown[]];
  const ev = (x: unknown) => evaluate(x, zoom, props, state);
  switch (op) {
    case 'zoom':
      return zoom;
    case 'get':
      return props[a[0] as string];
    case 'feature-state':
      return state[a[0] as string];
    case 'boolean': {
      const v = ev(a[0]);
      return typeof v === 'boolean' ? v : a.length > 1 ? ev(a[1]) : false;
    }
    case '+':
      return a.reduce<number>((s, x) => s + Number(ev(x)), 0);
    case '==':
      return ev(a[0]) === ev(a[1]);
    case '!=':
      return ev(a[0]) !== ev(a[1]);
    case 'case':
      for (let i = 0; i + 1 < a.length; i += 2) if (ev(a[i])) return ev(a[i + 1]);
      return ev(a[a.length - 1]);
    case 'interpolate': {
      // ['interpolate', ['linear'], input, x0, y0, x1, y1, ...]
      const x = Number(ev(a[1]));
      const stops = a.slice(2) as number[];
      if (x <= stops[0]) return stops[1];
      for (let i = 2; i < stops.length; i += 2) {
        if (x <= stops[i]) {
          const t = (x - stops[i - 2]) / (stops[i] - stops[i - 2]);
          return stops[i - 1] + t * (stops[i + 1] - stops[i - 1]);
        }
      }
      return stops[stops.length - 1];
    }
    default:
      return undefined;
  }
}

function ring(p: Path2D, coords: number[][], close: boolean) {
  coords.forEach(([lon, lat], i) => (i ? p.lineTo(mercX(lon), mercY(lat)) : p.moveTo(mercX(lon), mercY(lat))));
  if (close) p.closePath();
}

function toFeatures(data: GeoJSON.GeoJSON, promoteId?: string): Feature[] {
  const list: GeoJSON.Feature[] =
    data.type === 'FeatureCollection' ? data.features : data.type === 'Feature' ? [data] : [{ type: 'Feature', properties: {}, geometry: data }];
  return list.flatMap((f): Feature[] => {
    const g = f.geometry;
    const properties = (f.properties ?? {}) as Json;
    const id = promoteId ? (properties[promoteId] as string | number | undefined) : (f.id ?? undefined);
    if (!g) return [];
    if (g.type === 'Point') return [{ id, properties, pt: [mercX(g.coordinates[0]), mercY(g.coordinates[1])] }];
    const path = new Path2D();
    if (g.type === 'Polygon') g.coordinates.forEach((r) => ring(path, r, true));
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((poly) => poly.forEach((r) => ring(path, r, true)));
    else if (g.type === 'LineString') ring(path, g.coordinates, false);
    else if (g.type === 'MultiLineString') g.coordinates.forEach((l) => ring(path, l, false));
    else return [];
    return [{ id, properties, path }];
  });
}

/** One canvas per icon and colour: the SDF arrow is white, MapLibre tints it with icon-color / icon-halo-color. */
class Icons {
  private base = new Map<string, HTMLCanvasElement>();
  private tinted = new Map<string, HTMLCanvasElement>();

  add(id: string, data: ImageData) {
    const c = document.createElement('canvas');
    c.width = data.width;
    c.height = data.height;
    c.getContext('2d')!.putImageData(data, 0, 0);
    this.base.set(id, c);
  }

  get(id: string, color: string): HTMLCanvasElement | undefined {
    const key = `${id}|${color}`;
    const hit = this.tinted.get(key);
    if (hit) return hit;
    const b = this.base.get(id);
    if (!b) return undefined;
    const c = document.createElement('canvas');
    c.width = b.width;
    c.height = b.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(b, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    this.tinted.set(key, c);
    return c;
  }
}

interface Overlay {
  place(map: FlatMap): void;
}

export class FlatMap {
  private inset: Insets = { left: 0, top: 0, right: 0, bottom: 0 };
  readonly touchZoomRotate = { disableRotation() {} };
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** markers and popups; positioned from the top left of the map */
  readonly overlay: HTMLDivElement;
  private readonly layers: Layer[] = [];
  private readonly sources = new Map<string, Source>();
  private readonly states = new Map<string, Map<string | number, Json>>();
  private readonly icons = new Icons();
  private readonly overlays = new Set<Overlay>();
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly ro: ResizeObserver;
  private readonly cleanup: (() => void)[] = [];
  private readonly minZoom: number;
  private readonly maxZoom: number;
  private readonly limits?: { x0: number; x1: number; y0: number; y1: number };
  private fit: FlatMapOptions | null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  /** centre in zoom-0 world units */
  private cx = 0;
  private cy = 0;
  private z = 5;
  private frame = 0;
  private anim = 0;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private moving = false;
  private zoomed = false;
  private relief: FlatRelief | null = null;
  private wantRelief = false;
  private isLoaded = false;
  private removed = false;

  constructor(o: FlatMapOptions) {
    this.container = o.container;
    this.minZoom = o.minZoom ?? 0;
    this.maxZoom = o.maxZoom ?? 22;
    if (o.maxBounds) {
      const [[w, s], [e, n]] = o.maxBounds;
      this.limits = { x0: mercX(w), x1: mercX(e), y0: mercY(n), y1: mercY(s) };
    }
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'flat-map-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    this.ctx = ctx;
    this.overlay = document.createElement('div');
    Object.assign(this.overlay.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0' });
    Object.assign(this.container.style, { touchAction: 'none', overflow: 'hidden' });
    this.container.append(this.canvas, this.overlay);
    for (const l of o.style.layers) this.addLayer(l);
    this.fit = o;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.container);
    this.resize();
    this.bindInput();
    // MapLibre fires 'load' after the style is in; listeners added right after the constructor must still hear it
    setTimeout(() => {
      if (this.removed) return;
      this.isLoaded = true;
      this.emit('load');
      this.redraw();
    }, 0);
  }

  // ------------------------------------------------------------------ style
  addSource(id: string, s: { type: string; data?: unknown; url?: string; canvas?: HTMLCanvasElement; coordinates?: Coords; promoteId?: string }) {
    const src: Source = { type: s.type as Source['type'], features: [], promoteId: s.promoteId, coords: s.coordinates };
    this.sources.set(id, src);
    if (s.type === 'geojson') this.handle(id).setData(s.data as GeoJSON.GeoJSON | string);
    else if (s.type === 'image' && s.url) this.handle(id).updateImage({ url: s.url });
    else if (s.type === 'canvas') src.image = s.canvas;
  }

  addLayer(l: { id: string; type: string; source?: string; filter?: unknown; minzoom?: number; maxzoom?: number; paint?: Json; layout?: Json }) {
    this.layers.push({ ...l, paint: { ...l.paint }, layout: { ...l.layout } });
    this.redraw();
  }

  addImage(id: string, data: ImageData) {
    this.icons.add(id, data);
  }

  getLayer(id: string) {
    return this.layers.find((l) => l.id === id);
  }

  getSource(id: string) {
    return this.sources.has(id) ? this.handle(id) : undefined;
  }

  setPaintProperty(id: string, name: string, value: unknown) {
    const l = this.getLayer(id);
    if (l) l.paint[name] = value;
    this.redraw();
  }

  setLayoutProperty(id: string, name: string, value: unknown) {
    const l = this.getLayer(id);
    if (l) l.layout[name] = value;
    this.redraw();
  }

  setFeatureState(f: { source: string; id: string | number }, state: Json) {
    let m = this.states.get(f.source);
    if (!m) this.states.set(f.source, (m = new Map()));
    m.set(f.id, { ...m.get(f.id), ...state });
    this.redraw();
  }

  /** Fill layers only (all WeatherMap asks for): the topmost features under the point. */
  queryRenderedFeatures(point: { x: number; y: number }, o: { layers: string[] }) {
    const out: { id?: string | number; properties: Json; layer: { id: string } }[] = [];
    const at = this.unproject(point);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const l of [...this.layers].reverse()) {
      if (!o.layers.includes(l.id) || l.type !== 'fill' || !this.visible(l)) continue;
      for (const f of this.sources.get(l.source!)?.features ?? []) {
        if (!f.path || (l.filter && !evaluate(l.filter, this.z, f.properties))) continue;
        if (this.ctx.isPointInPath(f.path, mercX(at.lng), mercY(at.lat))) out.push({ id: f.id, properties: f.properties, layer: { id: l.id } });
      }
    }
    return out;
  }

  private handle(id: string) {
    const src = this.sources.get(id)!;
    return {
      setData: (data: GeoJSON.GeoJSON | string) => {
        if (typeof data !== 'string') {
          src.features = toFeatures(data, src.promoteId);
          this.redraw();
          return;
        }
        fetch(data)
          .then((r) => r.json())
          .then((d: GeoJSON.GeoJSON) => {
            src.features = toFeatures(d, src.promoteId);
            this.redraw();
          })
          .catch(() => undefined);
      },
      updateImage: (o: { url: string; coordinates?: Coords }) => {
        const img = new Image();
        img.onload = () => {
          src.image = img;
          if (o.coordinates) src.coords = o.coordinates;
          this.redraw();
        };
        img.src = o.url;
      },
      // a canvas source is drawn from the canvas on every frame: nothing to upload
      play: () => this.redraw(),
      pause: () => undefined,
    };
  }

  // ----------------------------------------------------------------- camera
  getContainer() {
    return this.container;
  }

  getCanvas() {
    return this.canvas;
  }

  loaded() {
    return this.isLoaded;
  }

  getZoom() {
    return this.z;
  }

  getCenter(): LngLat {
    return { lng: lonOf(this.cx), lat: latOf(this.cy) };
  }

  project(c: LngLatInput) {
    const { lng, lat } = toLngLat(c);
    if (this.relief) return this.relief.project(this.view(), mercX(lng), mercY(lat));
    const k = 2 ** this.z;
    return { x: (mercX(lng) - this.cx) * k + this.ox, y: (mercY(lat) - this.cy) * k + this.oy };
  }

  unproject(p: { x: number; y: number }): LngLat {
    if (this.relief) {
      const [x, y] = this.relief.pick(this.view(), p.x, p.y);
      return { lng: lonOf(x), lat: latOf(y) };
    }
    const [dx, dy] = this.step(p.x - this.ox, p.y - this.oy);
    return { lng: lonOf(this.cx + dx), lat: latOf(this.cy + dy) };
  }

  /** The map around a place as a picture of its own size (lib/captureMap.ts), whatever the screen shows; `q` pixels a CSS pixel. */
  async still(at: LngLat, zoom: number, width: number, height: number, q: number, down: number) {
    const o: View = { cx: mercX(at.lng), cy: mercY(at.lat), z: zoom, w: width / q, h: height / q, ox: width / q / 2, oy: (height / q) * down };
    if (this.relief) {
      const p = this.relief.project(o, o.cx, o.cy);
      return { canvas: await this.relief.still(o, q), x: p.x * q, y: p.y * q };
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const k = 2 ** zoom * q;
    this.paint(canvas.getContext('2d')!, [k, 0, 0, k, o.ox * q - o.cx * k, o.oy * q - o.cy * k], width, height, q, 0, undefined, zoom);
    return { canvas, x: o.ox * q, y: o.oy * q };
  }

  /** A step on the screen in world units. */
  private step(x: number, y: number, z = this.z): [number, number] {
    if (this.relief) return this.relief.step(z, x, y);
    return [x / 2 ** z, y / 2 ** z];
  }

  private view(): View {
    return { cx: this.cx, cy: this.cy, z: this.z, w: this.w, h: this.h, ox: this.ox, oy: this.oy };
  }

  /** The map as a relief model, or flat again. Its pictures load the first time; until then the map stays flat. */
  setRelief(on: boolean) {
    this.wantRelief = on;
    if (!on) {
      this.relief?.remove();
      this.relief = null;
      this.redraw();
      return;
    }
    if (this.relief) return;
    const relief = new FlatRelief(
      (ctx, world, w, h, scale, turn, shade, z) => this.paint(ctx, world, w, h, scale, turn, shade, z),
      () => {
        for (const o of this.overlays) o.place(this);
      },
    );
    relief.load().then(
      () => {
        if (this.removed || !this.wantRelief || this.relief) return relief.remove();
        this.relief = relief;
        this.canvas.after(relief.canvas);
        this.redraw();
      },
      () => relief.remove(), // no pictures: it stays flat
    );
  }

  /** Where the centre of the map sits: the middle of what the page's panels leave free. */
  private get ox() {
    return (this.w + this.inset.left - this.inset.right) / 2;
  }

  private get oy() {
    return (this.h + this.inset.top - this.inset.bottom) / 2;
  }

  setPadding(p: Insets) {
    this.inset = p;
    this.redraw();
  }

  jumpTo(o: { center?: LngLatInput; zoom?: number }) {
    this.stop();
    this.place(o.center ? toLngLat(o.center) : null, o.zoom ?? this.z);
    this.settle(0);
  }

  easeTo(o: { center?: LngLatInput; zoom?: number; duration?: number }) {
    this.animate(o.center ? toLngLat(o.center) : null, o.zoom ?? this.z, o.duration ?? 500);
  }

  flyTo(o: { center?: LngLatInput; zoom?: number; duration?: number }) {
    this.animate(o.center ? toLngLat(o.center) : null, o.zoom ?? this.z, o.duration ?? 900);
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.fit && w && h) {
      // the first size the map gets: fit the starting bounds into it, as MapLibre's `bounds` option does
      const [west, south, east, north] = this.fit.bounds;
      const p = this.fit.fitBoundsOptions?.padding ?? 0;
      const pad = typeof p === 'number' ? { left: p, top: p, right: p, bottom: p } : p;
      const bw = mercX(east) - mercX(west);
      const bh = mercY(south) - mercY(north);
      const z = Math.log2(Math.min((w - pad.left - pad.right) / bw, (h - pad.top - pad.bottom) / bh));
      this.fit = null;
      // the bounds go to the middle of their own room; setPadding() may have moved the map's middle there already
      const { left, top, right, bottom } = this.inset;
      this.cx = (mercX(west) + mercX(east)) / 2 - (pad.left - pad.right - left + right) / 2 / 2 ** z;
      this.cy = (mercY(north) + mercY(south)) / 2 - (pad.top - pad.bottom - top + bottom) / 2 / 2 ** z;
      this.z = z;
    }
    this.constrain();
    this.redraw(true);
  }

  remove() {
    this.removed = true;
    this.relief?.remove();
    this.stop();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.settleTimer);
    this.ro.disconnect();
    this.cleanup.forEach((f) => f());
    this.canvas.remove();
    this.overlay.remove();
    this.handlers.clear();
  }

  // ----------------------------------------------------------------- events
  on(type: string, fn: Handler) {
    let s = this.handlers.get(type);
    if (!s) this.handlers.set(type, (s = new Set()));
    s.add(fn);
    return this;
  }

  off(type: string, fn: Handler) {
    this.handlers.get(type)?.delete(fn);
    return this;
  }

  once(type: string, fn: Handler) {
    const wrap: Handler = (e) => {
      this.off(type, wrap);
      fn(e);
    };
    return this.on(type, wrap);
  }

  private emit(type: string, extra: Partial<MapEvent> = {}) {
    for (const fn of [...(this.handlers.get(type) ?? [])]) fn({ type, target: this, ...extra });
  }

  addOverlay(o: Overlay) {
    this.overlays.add(o);
    o.place(this);
  }

  removeOverlay(o: Overlay) {
    this.overlays.delete(o);
  }

  // ------------------------------------------------------------- movement
  /** Smallest zoom at which the view still fits inside maxBounds (MapLibre keeps the view inside them). */
  private floorZoom() {
    const b = this.limits;
    if (!b || !this.w || !this.h) return this.minZoom;
    return Math.max(this.minZoom, Math.log2(this.w / (b.x1 - b.x0)), Math.log2(this.h / (b.y1 - b.y0)));
  }

  private constrain() {
    this.z = Math.min(this.maxZoom, Math.max(this.floorZoom(), this.z));
    const b = this.limits;
    if (!b || !this.w) return;
    const k = 2 ** this.z;
    const keep = (c: number, lo: number, hi: number, before: number, after: number) =>
      hi - lo <= before + after ? (lo + before + hi - after) / 2 : Math.min(hi - after, Math.max(lo + before, c));
    this.cx = keep(this.cx, b.x0, b.x1, this.ox / k, (this.w - this.ox) / k);
    this.cy = keep(this.cy, b.y0, b.y1, this.oy / k, (this.h - this.oy) / k);
  }

  private place(center: LngLat | null, zoom: number) {
    this.placeWorld(center ? mercX(center.lng) : this.cx, center ? mercY(center.lat) : this.cy, zoom);
  }

  /** Move the camera (centre in world units) and tell listeners; `settle` ends the move. */
  private placeWorld(cx: number, cy: number, zoom: number) {
    if (!this.moving) {
      this.moving = true;
      this.emit('movestart');
    }
    if (zoom !== this.z) this.zoomed = true;
    this.cx = cx;
    this.cy = cy;
    this.z = zoom;
    this.constrain();
    this.emit('move');
    this.redraw();
  }

  /** Zoom keeping the map point under (x, y) where it is. */
  private zoomAround(x: number, y: number, zoom: number, at = this.unproject({ x, y })) {
    const z = Math.min(this.maxZoom, Math.max(this.floorZoom(), zoom));
    const [dx, dy] = this.step(x - this.ox, y - this.oy, z);
    this.placeWorld(mercX(at.lng) - dx, mercY(at.lat) - dy, z);
  }

  private settle(delay: number) {
    clearTimeout(this.settleTimer);
    const done = () => {
      if (!this.moving) return;
      this.moving = false;
      if (this.zoomed) this.emit('zoomend');
      this.zoomed = false;
      this.emit('moveend');
    };
    if (delay) this.settleTimer = setTimeout(done, delay);
    else done();
  }

  private stop() {
    if (this.anim) cancelAnimationFrame(this.anim);
    this.anim = 0;
  }

  private animate(center: LngLat | null, zoom: number, duration: number) {
    this.stop();
    if (reducedMotion() || duration <= 0) {
      this.place(center, zoom);
      this.settle(0);
      return;
    }
    const x0 = this.cx;
    const y0 = this.cy;
    const z0 = this.z;
    const x1 = center ? mercX(center.lng) : x0;
    const y1 = center ? mercY(center.lat) : y0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const e = ease(t);
      this.place({ lng: lonOf(x0 + (x1 - x0) * e), lat: latOf(y0 + (y1 - y0) * e) }, z0 + (zoom - z0) * e);
      if (t < 1) this.anim = requestAnimationFrame(step);
      else {
        this.anim = 0;
        this.settle(0);
      }
    };
    this.anim = requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ input
  private bindInput() {
    const el = this.container;
    const pts = new Map<number, { x: number; y: number }>();
    let pan: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
    let pinch: { d: number; z: number; lng: number; lat: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    let track: { t: number; x: number; y: number }[] = [];
    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const startPinch = () => {
      const [a, b] = [...pts.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const c = this.unproject(mid);
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: this.z, lng: c.lng, lat: c.lat };
      pan = null;
    };
    const down = (e: PointerEvent) => {
      // a popup's own buttons are not map taps
      if ((e.target as Element).closest?.('.maplibregl-popup')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.stop();
      const p = local(e);
      pts.set(e.pointerId, p);
      el.setPointerCapture?.(e.pointerId);
      if (pts.size === 1) {
        pan = { ...p, cx: this.cx, cy: this.cy, moved: false };
        track = [{ t: e.timeStamp, ...p }];
      } else if (pts.size === 2) startPinch();
    };
    const move = (e: PointerEvent) => {
      const p = local(e);
      if (!pts.has(e.pointerId)) {
        if (e.pointerType === 'mouse') this.emit('mousemove', { point: p, lngLat: this.unproject(p) });
        return;
      }
      pts.set(e.pointerId, p);
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.zoomAround(mid.x, mid.y, pinch.z + Math.log2(Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), pinch);
        return;
      }
      if (!pan) return;
      if (!pan.moved && Math.hypot(p.x - pan.x, p.y - pan.y) < TAP_SLOP_PX) return;
      pan.moved = true;
      const [dx, dy] = this.step(p.x - pan.x, p.y - pan.y);
      this.placeWorld(pan.cx - dx, pan.cy - dy, this.z);
      track.push({ t: e.timeStamp, ...p });
      if (track.length > 6) track.shift();
    };
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      const p = local(e);
      pts.delete(e.pointerId);
      if (pinch) {
        if (pts.size < 2) pinch = null;
        // one finger left after a pinch pans from where it is
        if (pts.size === 1) {
          const [q] = [...pts.values()];
          pan = { ...q, cx: this.cx, cy: this.cy, moved: true };
        } else this.settle(0);
        return;
      }
      const wasPan = pan;
      pan = null;
      if (!wasPan) return;
      if (wasPan.moved) {
        this.glide(track, e.timeStamp);
        return;
      }
      if (e.type === 'pointercancel') return;
      const ll = this.unproject(p);
      this.emit('click', { point: p, lngLat: ll });
      if (e.timeStamp - lastTap.t < DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) {
        lastTap = { t: 0, x: 0, y: 0 };
        this.emit('dblclick', { point: p, lngLat: ll });
        this.zoomAnimated(p, this.z + 1);
      } else lastTap = { t: e.timeStamp, ...p };
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.stop();
      const p = local(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      this.zoomAround(p.x, p.y, this.z - Math.max(-1, Math.min(1, dy / 300)));
      this.settle(200);
    };
    const leave = () => this.emit('mouseout');
    const key = (e: KeyboardEvent) => {
      const pan = (x: number, y: number) => {
        e.preventDefault();
        const [dx, dy] = this.step(x, y);
        const c = { lng: lonOf(this.cx + dx), lat: latOf(this.cy + dy) };
        this.animate(c, this.z, 200);
      };
      if (e.key === 'ArrowLeft') pan(-100, 0);
      else if (e.key === 'ArrowRight') pan(100, 0);
      else if (e.key === 'ArrowUp') pan(0, -100);
      else if (e.key === 'ArrowDown') pan(0, 100);
      else if (e.key === '+' || e.key === '=') this.animate(null, Math.min(this.maxZoom, Math.round(this.z) + 1), 300);
      else if (e.key === '-') this.animate(null, Math.max(this.floorZoom(), Math.round(this.z) - 1), 300);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    this.canvas.addEventListener('keydown', key);
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('wheel', wheel);
      this.canvas.removeEventListener('keydown', key);
    });
  }

  /** Keep a flicked map moving for a moment, slowing down. */
  private glide(track: { t: number; x: number; y: number }[], now: number) {
    const recent = track.filter((p) => now - p.t < 80);
    if (reducedMotion() || recent.length < 2) return this.settle(0);
    const a = recent[0];
    const b = recent[recent.length - 1];
    const dt = Math.max(1, b.t - a.t);
    const vx = (b.x - a.x) / dt;
    const vy = (b.y - a.y) / dt;
    if (Math.hypot(vx, vy) < 0.3) return this.settle(0);
    const [dx, dy] = this.step(vx * 250, vy * 250);
    const c = { lng: lonOf(this.cx - dx), lat: latOf(this.cy - dy) };
    this.animate(c, this.z, 450);
  }

  private zoomAnimated(p: { x: number; y: number }, zoom: number) {
    const target = Math.min(this.maxZoom, zoom);
    const ll = this.unproject(p);
    // the centre that keeps the tapped point under the finger at the new zoom
    const [dx, dy] = this.step(p.x - this.ox, p.y - this.oy, target);
    const c = { lng: lonOf(mercX(ll.lng) - dx), lat: latOf(mercY(ll.lat) - dy) };
    this.animate(c, target, 300);
  }

  // ----------------------------------------------------------------- render
  private redraw(now = false) {
    if (this.removed) return;
    if (now) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.draw();
      return;
    }
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.draw();
      });
    }
  }

  private visible(l: Layer) {
    if (l.layout.visibility === 'none') return false;
    if (l.minzoom !== undefined && this.z < l.minzoom) return false;
    return !(l.maxzoom !== undefined && this.z >= l.maxzoom);
  }

  private draw() {
    if (!this.w || !this.h) return;
    if (this.relief) {
      // under the relief only the sea's colour, where a fast pan runs past the picture
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.fillStyle = String(this.getLayer('bg')?.paint['background-color'] ?? '#000');
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.relief.show(this.view(), this.moving ? Math.min(1, this.dpr) : Math.min(2, this.dpr), !this.moving);
    } else {
      const k = 2 ** this.z * this.dpr;
      this.paint(this.ctx, [k, 0, 0, k, this.ox * this.dpr - this.cx * k, this.oy * this.dpr - this.cy * k], this.canvas.width, this.canvas.height, this.dpr, 0);
    }
    for (const o of this.overlays) o.place(this);
    this.emit('render');
  }

  /** The layers onto a canvas: `world` takes zoom-0 world units to its pixels, `shade` lights a relief (lib/flatRelief.ts). */
  private paint(ctx: CanvasRenderingContext2D, world: [number, number, number, number, number, number], width: number, height: number, scale: number, turn: number, shade?: CanvasImageSource, z = this.z) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    const k = 2 ** z;
    let lit = !shade;
    for (const l of this.layers) {
      if (!this.visible(l) || (shade && l.id === 'hillshade')) continue;
      // the light falls on the ground and its colours, not on the lines over them
      if (!lit && l.type === 'line') {
        lit = true;
        ctx.setTransform(...world);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'hard-light';
        ctx.drawImage(shade!, SHADE_PLACE.x, SHADE_PLACE.y, SHADE_PLACE.w, SHADE_PLACE.h);
        ctx.globalCompositeOperation = 'source-over';
      }
      const src = l.source ? this.sources.get(l.source) : undefined;
      const paint = (name: string, fallback: unknown, f?: Feature) =>
        evaluate(l.paint[name] ?? fallback, z, f?.properties, f?.id !== undefined ? this.states.get(l.source!)?.get(f.id) : undefined);
      ctx.globalAlpha = 1;
      if (l.type === 'background') {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = String(paint('background-color', '#000'));
        ctx.fillRect(0, 0, width, height);
      } else if (l.type === 'fill' && src) {
        ctx.setTransform(...world);
        ctx.globalAlpha = Number(paint('fill-opacity', 1));
        ctx.fillStyle = String(paint('fill-color', '#000'));
        for (const f of src.features) if (f.path && (!l.filter || evaluate(l.filter, z, f.properties))) ctx.fill(f.path);
      } else if (l.type === 'line' && src) {
        ctx.setTransform(...world);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = String(paint('line-color', '#000'));
        ctx.globalAlpha = Number(paint('line-opacity', 1));
        if (!ctx.globalAlpha) continue;
        for (const f of src.features) {
          if (!f.path || (l.filter && !evaluate(l.filter, z, f.properties))) continue;
          const width = Number(paint('line-width', 1, f));
          if (!(width > 0)) continue;
          ctx.lineWidth = width / k;
          ctx.stroke(f.path);
        }
      } else if (l.type === 'raster' && src?.image && src.coords) {
        const opacity = Number(paint('raster-opacity', 1));
        if (!opacity) continue;
        ctx.setTransform(...world);
        ctx.globalAlpha = opacity;
        ctx.imageSmoothingEnabled = paint('raster-resampling', 'linear') !== 'nearest';
        const [[west, north], , [east, south]] = src.coords;
        ctx.drawImage(src.image, mercX(west), mercY(north), mercX(east) - mercX(west), mercY(south) - mercY(north));
        ctx.imageSmoothingEnabled = true;
      } else if (l.type === 'symbol' && src) {
        this.drawIcons(ctx, l, src, paint, world, width, height, scale, turn, z);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawIcons(
    ctx: CanvasRenderingContext2D,
    l: Layer,
    src: Source,
    paint: (name: string, fallback: unknown, f?: Feature) => unknown,
    [a, b, c0, d, e, f0]: [number, number, number, number, number, number],
    width: number,
    height: number,
    scale: number,
    turn: number,
    z: number,
  ) {
    const id = String(l.layout['icon-image'] ?? '');
    const ink = this.icons.get(id, String(paint('icon-color', '#000')));
    if (!ink) return;
    const haloWidth = Number(paint('icon-halo-width', 0));
    const halo = haloWidth > 0 ? this.icons.get(id, String(paint('icon-halo-color', '#fff'))) : undefined;
    ctx.globalAlpha = Number(paint('icon-opacity', 1));
    for (const f of src.features) {
      if (!f.pt) continue;
      const x = a * f.pt[0] + c0 * f.pt[1] + e;
      const y = b * f.pt[0] + d * f.pt[1] + f0;
      if (x < -80 || y < -80 || x > width + 80 || y > height + 80) continue;
      const size = Number(evaluate(l.layout['icon-size'] ?? 1, z, f.properties)) * ink.width;
      const rot = ((Number(evaluate(l.layout['icon-rotate'] ?? 0, z, f.properties)) + turn) * Math.PI) / 180;
      const c = Math.cos(rot) * scale;
      const s = Math.sin(rot) * scale;
      ctx.setTransform(c, s, -s, c, x, y);
      if (halo) {
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.drawImage(halo, -size / 2 + dx * haloWidth, -size / 2 + dy * haloWidth, size, size);
      }
      ctx.drawImage(ink, -size / 2, -size / 2, size, size);
    }
  }
}

const ANCHOR_SHIFT: Record<string, string> = {
  center: 'translate(-50%,-50%)',
  left: 'translate(0,-50%)',
  right: 'translate(-100%,-50%)',
  top: 'translate(-50%,0)',
  bottom: 'translate(-50%,-100%)',
};

/** maplibregl.Marker's calls, for a FlatMap. */
export class FlatMarker implements Overlay {
  private readonly el: HTMLElement;
  private readonly anchor: string;
  private readonly offset: [number, number];
  private at: LngLat = { lng: 0, lat: 0 };
  private map: FlatMap | null = null;

  constructor(o: { element?: HTMLElement; anchor?: string; offset?: [number, number] } = {}) {
    this.el = o.element ?? document.createElement('div');
    this.el.classList.add('maplibregl-marker');
    Object.assign(this.el.style, { position: 'absolute', left: '0', top: '0' });
    this.anchor = o.anchor ?? 'center';
    this.offset = o.offset ?? [0, 0];
  }

  setLngLat(c: LngLatInput) {
    this.at = toLngLat(c);
    if (this.map) this.place(this.map);
    return this;
  }

  addTo(map: unknown) {
    this.map = map as FlatMap;
    this.map.overlay.appendChild(this.el);
    this.map.addOverlay(this);
    return this;
  }

  getElement() {
    return this.el;
  }

  remove() {
    this.map?.removeOverlay(this);
    this.map = null;
    this.el.remove();
    return this;
  }

  place(map: FlatMap) {
    const p = map.project(this.at);
    this.el.style.transform = `translate(${p.x + this.offset[0]}px,${p.y + this.offset[1]}px) ${ANCHOR_SHIFT[this.anchor] ?? ANCHOR_SHIFT.center}`;
  }
}

/** maplibregl.Popup's calls, for a FlatMap: same markup and class names, so the same CSS styles it. */
export class FlatPopup implements Overlay {
  readonly options: { anchor?: 'top' | 'bottom'; closeButton?: boolean; closeOnClick?: boolean; offset?: number; maxWidth?: string; className?: string };
  private readonly el: HTMLDivElement;
  private readonly content: HTMLDivElement;
  private at: LngLat = { lng: 0, lat: 0 };
  private map: FlatMap | null = null;
  private readonly closers = new Set<() => void>();
  private readonly mapClick = () => this.remove();

  constructor(o: FlatPopup['options'] = {}) {
    this.options = { ...o };
    this.el = document.createElement('div');
    this.el.style.position = 'absolute';
    this.el.style.left = this.el.style.top = '0';
    if (o.maxWidth) this.el.style.maxWidth = o.maxWidth;
    const tip = document.createElement('div');
    tip.className = 'maplibregl-popup-tip';
    this.content = document.createElement('div');
    this.content.className = 'maplibregl-popup-content';
    this.el.append(tip, this.content);
  }

  on(type: 'close', fn: () => void) {
    if (type === 'close') this.closers.add(fn);
    return this;
  }

  setLngLat(c: LngLatInput) {
    this.at = toLngLat(c);
    if (this.map) this.place(this.map);
    return this;
  }

  setDOMContent(node: Node) {
    this.content.replaceChildren();
    if (this.options.closeButton !== false) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'maplibregl-popup-close-button';
      b.setAttribute('aria-label', 'Close popup');
      b.textContent = '×';
      b.addEventListener('click', () => this.remove());
      this.content.append(b);
    }
    this.content.append(node);
    return this;
  }

  isOpen() {
    return !!this.map;
  }

  addTo(map: unknown) {
    this.map = map as FlatMap;
    this.map.overlay.appendChild(this.el);
    this.map.addOverlay(this);
    if (this.options.closeOnClick !== false) this.map.on('click', this.mapClick);
    return this;
  }

  getElement() {
    return this.el;
  }

  remove() {
    if (!this.map) return this;
    this.map.removeOverlay(this);
    this.map.off('click', this.mapClick);
    this.map = null;
    this.el.remove();
    for (const fn of this.closers) fn();
    return this;
  }

  place(map: FlatMap) {
    const anchor = this.options.anchor ?? 'bottom';
    const off = this.options.offset ?? 0;
    this.el.className = `maplibregl-popup maplibregl-popup-anchor-${anchor} ${this.options.className ?? ''}`.trim();
    const p = map.project(this.at);
    const dy = anchor === 'top' ? off : -off;
    this.el.style.transform = `translate(${p.x}px,${p.y + dy}px) ${ANCHOR_SHIFT[anchor]}`;
  }
}
