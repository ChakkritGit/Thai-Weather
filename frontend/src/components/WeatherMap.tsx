'use client';

import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { CanvasSource, GeoJSONSource, ImageSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { api, type AirForecast, type AirStation, type GridData, type GridDesc, type LayerMeta, type RadarFrame, type RunMeta } from '../lib/api';
import { buildRadarLut, decode, hexToRgb } from '../lib/color';
import { gridBounds, gridLines, imageCoordinates, rasterFor, sampleGrid, type Bounds, type Raster } from '../lib/render';
import { paintInto, paintUrl, retire } from '../lib/gridPaint';
import { fmtNum } from '../lib/format';
import { useT } from '../i18n';
import { MAP_READY_EVENT } from '@/components/Splash';
import { pmLut, resample, samplePm } from '../lib/pmField';
import { addRelief, lean, paintRelief, redrape, stand } from '../lib/map3d';
import { FlatMap, FlatMarker, FlatPopup, type FlatMapOptions } from '../lib/flatMap';

/** A second tap within this time is a double tap (zoom), not two selections. */
const DOUBLE_TAP_MS = 300;

export interface MapPoint {
  lat: number;
  lon: number;
}

/** A province under an alert that day. */
export interface AlertPin extends MapPoint {
  id: string;
  severity: 1 | 2 | 3;
  name: string;
  text: string;
}

export interface MapInsets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Props {
  run: RunMeta;
  layer: LayerMeta;
  windLayer?: LayerMeta;
  index: number;
  res: 'fine' | 'coarse';
  lut: Uint8ClampedArray;
  theme: 'light' | 'dark';
  showGrid?: boolean;
  /** drawn as a relief model that can be turned and tilted (lib/map3d.ts); a map without WebGL stays flat */
  relief?: boolean;
  selected?: MapPoint | null;
  /** provinces to mark with a glowing pin (null/undefined = none) */
  alerts?: AlertPin[] | null;
  /** what the page's panels cover on a desktop: the map keeps its places clear of them */
  insets?: MapInsets;
  /** PM2.5 stations to draw as labelled dots (null/undefined = hidden) */
  air?: AirStation[] | null;
  /** PM2.5 forecast frame to draw instead of the weather layer (null/undefined = hidden) */
  pm?: { field: AirForecast; frame: Uint8Array } | null;
  /** latest radar frame to overlay above the weather layer (null/undefined = hidden) */
  radar?: RadarFrame | null;
  onSelect?: (p: MapPoint) => void;
  onMap?: (map: MLMap | null) => void;
  onLoading?: (loading: boolean) => void;
  className?: string;
  ariaLabel: string;
}

const THAILAND: [number, number, number, number] = [97.3, 5.6, 105.7, 20.5];
const LAND_ONLY = new Set(['temp', 'heat', 'rh']);
let radarLut: Uint8ClampedArray | null = null;
let pmLutCache: Uint8ClampedArray | null = null;

const CITIES: { th: string; en: string; lat: number; lon: number }[] = [
  { th: 'กรุงเทพฯ', en: 'Bangkok', lat: 13.7563, lon: 100.5018 },
  { th: 'เชียงใหม่', en: 'Chiang Mai', lat: 18.7883, lon: 98.9853 },
  { th: 'เชียงราย', en: 'Chiang Rai', lat: 19.9105, lon: 99.8406 },
  { th: 'พิษณุโลก', en: 'Phitsanulok', lat: 16.8211, lon: 100.2659 },
  { th: 'ขอนแก่น', en: 'Khon Kaen', lat: 16.4419, lon: 102.836 },
  { th: 'นครราชสีมา', en: 'Nakhon Ratchasima', lat: 14.9799, lon: 102.0978 },
  { th: 'อุบลราชธานี', en: 'Ubon Ratchathani', lat: 15.2287, lon: 104.8564 },
  { th: 'อุดรธานี', en: 'Udon Thani', lat: 17.4138, lon: 102.7872 },
  { th: 'พัทยา', en: 'Pattaya', lat: 12.9236, lon: 100.8825 },
  { th: 'หัวหิน', en: 'Hua Hin', lat: 12.5684, lon: 99.9577 },
  { th: 'สุราษฎร์ธานี', en: 'Surat Thani', lat: 9.1382, lon: 99.3215 },
  { th: 'ภูเก็ต', en: 'Phuket', lat: 7.8804, lon: 98.3923 },
  { th: 'หาดใหญ่', en: 'Hat Yai', lat: 7.0086, lon: 100.4747 },
  { th: 'ดอยอินทนนท์', en: 'Doi Inthanon', lat: 18.5885, lon: 98.4867 },
];

/** Read a CSS custom property (token) at runtime. */
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function parseColor(c: string): [number, number, number, number] {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  // the CSS build shortens rgba() to #rrggbbaa
  if (c.length === 9) return [...hexToRgb(c.slice(0, 7)), parseInt(c.slice(7), 16) / 255];
  return [...hexToRgb(c), 1];
}

let staticPromise: Promise<{ hillshade: GridData; thai: GridData }> | null = null;
/**
 * The shaded relief and the Thailand mask, fetched once for the page. A failure is never kept: a cached rejection
 * left the weather colours, relief and PM2.5 blank until a reload. The relief and PM2.5 effects ask only once, so a
 * blip is retried here (1, 2, 4 s), and a caller after a final failure starts over.
 */
const loadStatic = () =>
  (staticPromise ??= (async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const [hillshade, thai] = await Promise.all([api.staticLayer('hillshade'), api.staticLayer('thai')]);
        return { hillshade, thai };
      } catch (err) {
        if (attempt === 3) throw err;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
  })().catch((err: unknown) => {
    staticPromise = null;
    throw err;
  }));

const FINE_GRID_INK = 'rgb(12,16,22)';

function gridLineCollection(g: GridDesc, clip: Bounds): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: gridLines(g, clip) } }],
  };
}

/** A MapLibre marker in the map's one layer of names and pins (`.map-marks`), as the Canvas 2D stand-in keeps its own. */
class Mark extends maplibregl.Marker {
  addTo(map: MLMap) {
    super.addTo(map);
    const box = map.getCanvasContainer();
    let marks = box.querySelector(':scope > .map-marks');
    if (!marks) {
      marks = document.createElement('div');
      marks.className = 'map-marks';
      box.append(marks);
    }
    marks.append(this.getElement());
    return this;
  }
}

/** A marker or popup for whichever map draws: MapLibre's, or the Canvas 2D stand-in's (same calls). */
/** an alert pin's square to press, px: as high and wide in deck.css */
const PIN = 24;
const newMarker = (map: MLMap, o: maplibregl.MarkerOptions) =>
  (map instanceof FlatMap ? new FlatMarker(o as ConstructorParameters<typeof FlatMarker>[0]) : new Mark(o)) as maplibregl.Marker;
const newPopup = (map: MLMap, o: maplibregl.PopupOptions) =>
  (map instanceof FlatMap ? new FlatPopup(o as FlatPopup['options']) : new maplibregl.Popup(o)) as unknown as maplibregl.Popup;

function arrowImage(): ImageData {
  const s = 32;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  // arrow pointing up (north); rotated to the direction the wind blows towards
  ctx.moveTo(16, 3);
  ctx.lineTo(24, 15);
  ctx.lineTo(18.5, 14);
  ctx.lineTo(18.5, 29);
  ctx.lineTo(13.5, 29);
  ctx.lineTo(13.5, 14);
  ctx.lineTo(8, 15);
  ctx.closePath();
  ctx.fill();
  return ctx.getImageData(0, 0, s, s);
}

export function WeatherMap(props: Props) {
  const { run, layer, windLayer, index, res, lut, theme, showGrid, selected, onSelect, onMap, onLoading } = props;
  const { lang, pick, t } = useT();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const rasterRef = useRef<Raster | null>(null);
  // the object URL each image layer shows now (lib/gridPaint.ts), revoked when the next one replaces it
  const layerUrls = useRef<Partial<Record<'weather' | 'pm25' | 'hillshade', string>>>({});
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentRef = useRef<{ data: GridData; grid: GridDesc; layer: LayerMeta } | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const cityMarkers = useRef<maplibregl.Marker[]>([]);
  const airMarkers = useRef<maplibregl.Marker[]>([]);
  const [hover, setHover] = useState<{ x: number; y: number; text: string; place: string } | null>(null);
  // neither MapLibre (WebGL) nor the Canvas 2D stand-in could start: the map says why instead of staying blank
  const [noMap, setNoMap] = useState(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  // the hover read-out tells the PM2.5 forecast while it has the map
  const pmRef = useRef(props.pm);
  pmRef.current = props.pm;

  const fineBounds = gridBounds(run.fine_grid);

  /** An image layer's new picture; the one it replaces is revoked a little later (lib/gridPaint.ts). */
  const showLayer = (map: MLMap, id: 'weather' | 'pm25' | 'hillshade', url: string) => {
    (map.getSource(id) as ImageSource).updateImage({ url, coordinates: imageCoordinates(fineBounds) });
    retire(layerUrls.current[id]);
    layerUrls.current[id] = url;
  };
  useEffect(() => {
    const urls = layerUrls.current;
    return () => Object.values(urls).forEach(retire);
  }, []);

  // ---------------------------------------------------------------- init
  useEffect(() => {
    // the worker module is served from public/ (scripts/copy-maplibre-worker.mjs), same origin
    maplibregl.setWorkerUrl(`/maplibre/${maplibregl.getVersion()}/maplibre-gl-worker.mjs`);
    const desk = window.matchMedia('(max-width: 860px)').matches ? null : (props.insets ?? null);
    // a phone opens with the whole country between its chips and its tray, then moves freely under them
    const phone = { left: 8, top: 128, right: 58, bottom: 262 };
    const options = {
      container: container.current!,
      // no fades: in 3D the ground is drawn once per change, half-way through a fade
      style: { version: 8 as const, transition: { duration: 0, delay: 0 }, sources: {}, layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': token('--color-map-ocean') } }] },
      bounds: THAILAND,
      fitBoundsOptions: { padding: desk ?? phone },
      // phones: the bottom sheet covers the lower ~60 % of the map, so leave room to lift the south above it
      maxBounds: [
        [fineBounds.west - (desk ? 21 : 4), fineBounds.south - 12],
        [fineBounds.east + (desk ? 14 : 4), fineBounds.north + (desk ? 9 : 6)],
      ] as [[number, number], [number, number]],
      minZoom: 4,
      maxZoom: 11,
    };
    let map: MLMap;
    try {
      if (!webglAvailable()) throw new Error('no WebGL');
      map = new maplibregl.Map({ ...options, dragRotate: false, pitchWithRotate: false, attributionControl: false });
    } catch {
      // no WebGL (iOS Lockdown Mode turns it off): the same map drawn with Canvas 2D, which only lacks the map glass
      try {
        map = new FlatMap(options as FlatMapOptions) as unknown as MLMap;
      } catch {
        setNoMap(true);
        window.dispatchEvent(new Event(MAP_READY_EVENT)); // nothing to wait for: lift the opening splash now
        return;
      }
    }
    map.touchZoomRotate.disableRotation();
    if (desk) {
      map.setPadding(desk);
      // again: the opening fit already made room for the panels, and the padding just moved it by as much
      if (!(map instanceof FlatMap)) map.fitBounds(THAILAND, { duration: 0 });
    }
    // iOS Safari: cancel its own pinch gesture over the map, otherwise it may zoom the page instead of the map
    const el = container.current!;
    const stopPageZoom = (e: Event) => e.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(type, stopPageZoom, { passive: false });
    // the map's data credits are printed under the legend (components/Legend.tsx) instead of an "i"
    // button floating between the timeline and the bottom navigation
    mapRef.current = map;
    const raster = rasterFor(fineBounds, run.fine_grid.nx * 2);
    rasterRef.current = raster;
    const radarCanvas = document.createElement('canvas');
    radarCanvas.width = raster.width;
    radarCanvas.height = raster.height;
    radarCanvasRef.current = radarCanvas;
    const coords = imageCoordinates(fineBounds);
    const blank =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    map.on('load', () => {
      map.addSource('countries', { type: 'geojson', data: '/geo/around-v1.json' });
      map.addSource('provinces', { type: 'geojson', data: api.geoUrl('provinces'), promoteId: 'id' });
      map.addSource('hillshade', { type: 'image', url: blank, coordinates: coords });
      map.addSource('weather', { type: 'image', url: blank, coordinates: coords });
      map.addSource('pm25', { type: 'image', url: blank, coordinates: coords });
      // a canvas source: playback redraws it in place. An image source would drop its texture on every
      // updateImage(), which shows as a blank flash between radar frames.
      map.addSource('radar', { type: 'canvas', canvas: radarCanvas, coordinates: coords, animate: false });
      map.addSource('grid', { type: 'geojson', data: gridLineCollection(run.coarse_grid, fineBounds) });
      if (res === 'fine') map.addSource('fine-grid', { type: 'geojson', data: gridLineCollection(run.fine_grid, fineBounds) });
      map.addSource('wind', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addImage('arrow', arrowImage(), { sdf: true });

      map.addLayer({ id: 'countries-fill', type: 'fill', source: 'countries', paint: { 'fill-color': token('--color-map-landOutside') } });
      map.addLayer({ id: 'provinces-fill', type: 'fill', source: 'provinces', paint: { 'fill-color': token('--color-map-land') } });
      map.addLayer({ id: 'hillshade', type: 'raster', source: 'hillshade', paint: { 'raster-fade-duration': 0 } });
      map.addLayer({
        id: 'weather',
        type: 'raster',
        source: 'weather',
        paint: { 'raster-opacity': 0.88, 'raster-fade-duration': 0, 'raster-resampling': res === 'coarse' ? 'nearest' : 'linear' },
      });
      // PM2.5 forecast: a 0.2° field, smoothed by the GPU; shown in place of the weather layer
      map.addLayer({
        id: 'pm25',
        type: 'raster',
        source: 'pm25',
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.8, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
      });
      map.addLayer({
        id: 'radar',
        type: 'raster',
        source: 'radar',
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
      });
      map.addLayer({ id: 'grid', type: 'line', source: 'grid', layout: { visibility: 'none' }, paint: { 'line-color': token('--color-map-coarseGrid'), 'line-width': 0.8 } });
      if (res === 'fine') {
        // 2.2 km cell edges; only readable once zoomed in
        map.addLayer({
          id: 'fine-grid',
          type: 'line',
          source: 'fine-grid',
          minzoom: 8,
          layout: { visibility: 'none' },
          // dark ink in both themes: the weather colours under it are mostly light, a pale line vanishes
          paint: {
            'line-color': FINE_GRID_INK,
            'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 11, 0.8],
            'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0, 9, 0.4, 11, 0.6],
          },
        });
      }
      map.addLayer({ id: 'provinces-line', type: 'line', source: 'provinces', paint: { 'line-color': token('--color-map-provinceBorder'), 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 9, 1.2] } });
      map.addLayer({
        id: 'provinces-hover',
        type: 'line',
        source: 'provinces',
        paint: {
          'line-color': token('--color-map-provinceHover'),
          'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 2, 0],
        },
      });
      map.addLayer({ id: 'countries-line', type: 'line', source: 'countries', paint: { 'line-color': token('--color-map-border'), 'line-width': 1.1 } });
      map.addLayer({
        id: 'wind',
        type: 'symbol',
        source: 'wind',
        layout: {
          'icon-image': 'arrow',
          'icon-rotate': ['+', ['get', 'dir'], 180],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': ['interpolate', ['linear'], ['get', 'speed'], 0, 0.3, 4, 0.5, 10, 0.75, 20, 0.95],
        },
        paint: { 'icon-color': token('--color-fg-default'), 'icon-halo-color': token('--color-bg-surface'), 'icon-halo-width': 1, 'icon-opacity': 0.8 },
      });

      if (!(map instanceof FlatMap)) addRelief(map, 'grid');

      for (const c of CITIES) {
        const el = document.createElement('div');
        el.className = 'city-label';
        el.textContent = lang === 'th' ? c.th : c.en;
        cityMarkers.current.push(newMarker(map, { element: el, anchor: 'left', offset: [-3, 0] }).setLngLat([c.lon, c.lat]).addTo(map));
      }
      setReady(true);
    });

    let hovered: string | number | undefined;
    map.on('mousemove', (e) => {
      const cur = currentRef.current;
      const f = map.queryRenderedFeatures(e.point, { layers: ['provinces-fill'] })[0];
      if (hovered !== undefined && hovered !== f?.id) map.setFeatureState({ source: 'provinces', id: hovered }, { hover: false });
      hovered = f?.id;
      if (hovered !== undefined) map.setFeatureState({ source: 'provinces', id: hovered }, { hover: true });
      const place = f ? String(f.properties?.[lang === 'th' ? 'name_th' : 'name_en'] ?? '') : '';
      const pm = pmRef.current;
      if (pm) {
        const ug = samplePm(pm.field, pm.frame, e.lngLat.lat, e.lngLat.lng);
        return setHover(ug === null ? null : { x: e.point.x, y: e.point.y, text: `PM2.5 ${fmtNum(ug, 0)} µg/m³`, place });
      }
      if (!cur) return;
      const code = sampleGrid(cur.data.codes, cur.grid, e.lngLat.lat, e.lngLat.lng);
      if (code === null) return setHover(null);
      const v = decode(cur.layer.encoding, code);
      const digits = cur.layer.id === 'rain' && v < 10 ? 1 : cur.layer.unit === '%' ? 0 : 1;
      setHover({
        x: e.point.x,
        y: e.point.y,
        text: `${fmtNum(v, digits)} ${cur.layer.unit}`,
        place,
      });
    });
    map.on('mouseout', () => setHover(null));
    // A tap selects the point only once it is clear it was not the first half of a double tap: selecting
    // straight away opened the sheet and moved the map, which cancelled MapLibre's double-tap zoom.
    let tapTimer: ReturnType<typeof setTimeout> | undefined;
    let lastTap = 0;
    map.on('click', (e) => {
      const now = performance.now();
      clearTimeout(tapTimer);
      if (now - lastTap < DOUBLE_TAP_MS) {
        lastTap = 0;
        return;
      }
      lastTap = now;
      const p = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      tapTimer = setTimeout(() => onSelectRef.current?.(p), DOUBLE_TAP_MS);
    });
    // MapLibre's touch double-tap zoom swallows the second tap (no second click): a zoom or move
    // starting inside the window means it was a gesture, not a selection.
    map.on('dblclick', () => clearTimeout(tapTimer));
    map.on('movestart', () => clearTimeout(tapTimer));
    onMap?.(map);

    return () => {
      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.removeEventListener(type, stopPageZoom);
      onMap?.(null);
      cityMarkers.current = [];
      clearTimeout(tapTimer);
      map.remove();
      mapRef.current = null;
    };
    // map is created once per run grid
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.run_id]);

  // ------------------------------------------------------- theme colours
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setPaintProperty('bg', 'background-color', token('--color-map-ocean'));
    map.setPaintProperty('countries-fill', 'fill-color', token('--color-map-landOutside'));
    map.setPaintProperty('provinces-fill', 'fill-color', token('--color-map-land'));
    map.setPaintProperty('provinces-line', 'line-color', token('--color-map-provinceBorder'));
    map.setPaintProperty('provinces-hover', 'line-color', token('--color-map-provinceHover'));
    map.setPaintProperty('countries-line', 'line-color', token('--color-map-border'));
    map.setPaintProperty('grid', 'line-color', token('--color-map-coarseGrid'));
    map.setPaintProperty('wind', 'icon-color', token('--color-fg-default'));
    map.setPaintProperty('wind', 'icon-halo-color', token('--color-bg-surface'));
    if (!(map instanceof FlatMap))
      paintRelief(map, { sky: token('--color-map-sky'), haze: token('--color-map-haze'), shadow: token('--color-map-reliefShadow'), light: token('--color-map-reliefLight') });
    redrape(map);

    let cancelled = false;
    loadStatic().then(({ hillshade }) => {
      if (cancelled || !rasterRef.current) return;
      const [r, g, b, a] = parseColor(token('--color-map-hillshade'));
      const hLut = new Uint8ClampedArray(256 * 4);
      for (let i = 0; i < 256; i++) hLut.set([r, g, b, Math.round((i / 255) * a * 255)], i * 4);
      const opts = { edgeFadeDeg: 0.8, edgeBounds: fineBounds };
      return paintUrl({ raster: rasterRef.current, codes: hillshade.codes, grid: run.fine_grid, lut: hLut, opts });
    }).then((url) => {
      if (url && cancelled) URL.revokeObjectURL(url);
      else if (url) showLayer(map, 'hillshade', url);
    }).catch(() => undefined); // already retried in loadStatic: the map goes on without relief
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, ready]);

  // -------------------------------------------------------------- 2D / 3D
  const relief = props.relief ?? false;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !relief) return;
    const flat: unknown = map;
    if (flat instanceof FlatMap) {
      flat.setRelief(true);
      flat.easeTo({ zoom: flat.getZoom() + lean(map) });
      return () => {
        flat.setRelief(false);
        flat.easeTo({ zoom: flat.getZoom() + lean(map, true) });
      };
    }
    return stand(map, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, [relief, ready]);

  // ---------------------------------------------------------- alert pins
  const alerts = props.alerts;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !alerts?.length) return;
    const pins = alerts.map((a) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'alert-pin';
      el.dataset.sev = String(a.severity);
      el.setAttribute('aria-label', `${a.name}: ${a.text}`);
      const beam = document.createElement('i');
      const tag = document.createElement('span');
      tag.textContent = a.name;
      const small = document.createElement('small');
      small.textContent = a.text;
      tag.append(small);
      el.append(beam, tag);
      // the press stays on the pin (as on the PM2.5 dots): the map would read it as a tap of its own
      for (const type of ['pointerdown', 'mousedown', 'touchstart', 'dblclick'] as const) el.addEventListener(type, (ev) => ev.stopPropagation());
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectRef.current?.({ lat: a.lat, lon: a.lon });
      });
      return newMarker(map, { element: el, anchor: 'bottom', offset: [0, PIN / 2] }).setLngLat([a.lon, a.lat]).addTo(map);
    });
    // two closer than a fingertip cannot be told apart by one: until the map is nearer, the lesser of them only shows
    const byWeight = alerts.map((a, i) => ({ a, el: pins[i].getElement() })).sort((x, y) => y.a.severity - x.a.severity);
    const space = () => {
      const free: { x: number; y: number }[] = [];
      for (const { a, el } of byWeight) {
        const at = map.project([a.lon, a.lat]);
        el.inert = free.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < PIN);
        if (!el.inert) free.push(at);
      }
    };
    space();
    map.on('moveend', space);
    return () => {
      map.off('moveend', space);
      pins.forEach((m) => m.remove());
    };
  }, [alerts, ready]);

  // PM2.5 stations: HTML markers (the map style has no glyphs), coloured by the PCD level; a tap
  // opens the point panel there, like a tap anywhere else
  const air = props.air;
  useEffect(() => {
    const map = mapRef.current;
    airMarkers.current.forEach((m) => m.remove());
    airMarkers.current = [];
    if (!map || !ready || !air?.length) return;
    // zoomed out, the numbers overlap (Bangkok has dozens of stations): plain dots until zoom 7
    const box = map.getContainer();
    const compact = () => (box.dataset.aqCompact = map.getZoom() < 7 ? 'true' : 'false');
    compact();
    map.on('zoomend', compact);

    // the station's details above its dot: on hover (desktop) and pinned by a tap (any device)
    const th = lang === 'th';
    const popup = newPopup(map, { closeButton: true, closeOnClick: true, offset: 14, maxWidth: '260px', className: 'aq-popup' });
    let pinned: string | null = null;
    popup.on('close', () => (pinned = null));
    const add = (parent: HTMLElement, tag: string, cls: string, text?: string) => {
      const n = document.createElement(tag);
      n.className = cls;
      if (text !== undefined) n.textContent = text;
      parent.appendChild(n);
      return n;
    };
    const content = (s: AirStation) => {
      const root = document.createElement('div');
      root.className = 'aq-pop';
      add(root, 'b', 'aq-pop-name', (th ? s.name_th : s.name_en || s.name_th).trim());
      if (s.area_th) add(root, 'span', 'aq-pop-area', s.area_th);
      const row = add(root, 'div', 'aq-pop-value');
      const dot = add(row, 'i', 'aq-pop-dot');
      dot.style.background = s.color ?? 'var(--color-fg-subtle)';
      add(row, 'strong', '', String(Math.round(s.pm25)));
      add(row, 'span', 'aq-pop-unit', 'µg/m³ PM2.5');
      add(root, 'span', 'aq-pop-level', `${th ? s.label_th : s.label_en}${s.aqi != null ? ` · AQI ${s.aqi}` : ''}`);
      const when = new Date(s.time).toLocaleTimeString(th ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
      add(root, 'span', 'aq-pop-time', th ? `วัดเมื่อ ${when} น. · Air4Thai` : `Measured ${when} · Air4Thai`);
      // taps inside the card must not reach the map (its click would close the card or pick a point)
      for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click', 'dblclick'] as const) {
        root.addEventListener(type, (ev) => ev.stopPropagation());
      }
      const go = add(root, 'button', 'btn aq-pop-go', th ? 'ดูพยากรณ์ที่นี่' : 'Forecast here') as HTMLButtonElement;
      go.type = 'button';
      go.addEventListener('click', () => {
        popup.remove();
        onSelectRef.current?.({ lat: s.lat, lon: s.lon });
      });
      return root;
    };
    // open downwards in the upper half: above a dot near the top the card sat under the layer chips
    // hover: the card stays while the pointer travels from the dot into it
    let hideTimer: number | undefined;
    const keep = () => window.clearTimeout(hideTimer);
    const hideSoon = () => {
      keep();
      hideTimer = window.setTimeout(() => {
        if (!pinned) popup.remove();
      }, 250);
    };
    const show = (s: AirStation) => {
      keep();
      const y = map.project([s.lon, s.lat]).y;
      popup.options.anchor = y < map.getContainer().clientHeight * 0.5 ? 'top' : 'bottom';
      popup.setLngLat([s.lon, s.lat]).setDOMContent(content(s));
      // addTo() on an open popup closes it first, and that 'close' unpinned the card: a tap after
      // the hover (or the touch's emulated hover) left it to the next mouseleave, which hid it
      if (!popup.isOpen()) {
        popup.addTo(map);
        const el = popup.getElement();
        el?.addEventListener('mouseenter', keep);
        el?.addEventListener('mouseleave', hideSoon);
      }
      setHover(null);
    };

    for (const s of air) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'aq-marker';
      el.dataset.level = String(s.level ?? '');
      el.style.setProperty('--aq', s.color ?? 'var(--color-fg-subtle)');
      el.textContent = String(Math.round(s.pm25));
      const name = lang === 'th' ? s.name_th : s.name_en || s.name_th;
      el.setAttribute('aria-label', `${name}: PM2.5 ${Math.round(s.pm25)} µg/m³ (${lang === 'th' ? s.label_th : s.label_en})`);
      el.addEventListener('mouseenter', () => {
        if (!pinned) show(s);
      });
      el.addEventListener('mouseleave', () => {
        if (!pinned) hideSoon();
      });
      // MapLibre makes its own map 'click' from the press and release on its container, so a tap on
      // the dot also "clicked" the map: the card closed at once and the point panel opened instead.
      // Stopping the press itself keeps the gesture on the dot.
      for (const type of ['pointerdown', 'mousedown', 'touchstart', 'dblclick'] as const) {
        el.addEventListener(type, (ev) => ev.stopPropagation());
      }
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        show(s);
        pinned = s.id;
      });
      airMarkers.current.push(newMarker(map, { element: el }).setLngLat([s.lon, s.lat]).addTo(map));
    }
    return () => {
      map.off('zoomend', compact);
      keep();
      popup.remove();
    };
  }, [air, ready, lang]);

  useEffect(() => {
    cityMarkers.current.forEach((m, i) => (m.getElement().textContent = lang === 'th' ? CITIES[i].th : CITIES[i].en));
  }, [lang]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const vis = showGrid ? 'visible' : 'none';
    // the coarse map shows the driving-model cell edges, the fine map the fine-grid ones
    map.setLayoutProperty('grid', 'visibility', showGrid && res === 'coarse' ? 'visible' : 'none');
    if (map.getLayer('fine-grid')) map.setLayoutProperty('fine-grid', 'visibility', vis);
  }, [showGrid, ready, res]);

  // --------------------------------------------------------- weather layer
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    let cancelled = false;
    const grid = res === 'fine' ? run.fine_grid : run.coarse_grid;
    onLoading?.(true);
    Promise.all([api.layer(run.run_id, layer.id, index, res, layer.daily), loadStatic()])
      .then(async ([data, statics]) => {
        if (cancelled) return;
        const url = await paintUrl({
          raster: rasterRef.current!,
          codes: data.codes,
          grid,
          lut,
          opts: {
            mask: statics.thai.codes,
            maskGrid: run.fine_grid,
            // land-surface quantities are only meaningful inside Thailand;
            // rain, cloud and wind keep their context over the sea
            outsideAlpha: LAND_ONLY.has(layer.id) ? 0 : 0.6,
            edgeFadeDeg: LAND_ONLY.has(layer.id) ? 0 : 0.8,
            edgeBounds: fineBounds,
          },
        });
        if (cancelled) return URL.revokeObjectURL(url);
        showLayer(map, 'weather', url);
        map.setPaintProperty('weather', 'raster-resampling', res === 'coarse' ? 'nearest' : 'linear');
        currentRef.current = { data, grid, layer };
      })
      .catch(() => undefined)
      .finally(() => {
        if (cancelled) return;
        onLoading?.(false);
        window.dispatchEvent(new Event(MAP_READY_EVENT)); // lifts the opening splash (first time only)
      });
    // prefetch the next frame for smooth playback
    const next = layer.daily ? index + 1 : index + 1;
    const max = layer.daily ? run.days.length : run.times.length;
    if (next < max) api.layer(run.run_id, layer.id, next, res, layer.daily).catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, run.run_id, layer.id, index, res, lut]);

  // ----------------------------------------------------------- radar overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const frame = props.radar;
    const g = run.fine_grid;
    if (!frame || frame.ny !== g.ny || frame.nx !== g.nx || !rasterRef.current) {
      map.setLayoutProperty('radar', 'visibility', 'none');
      return;
    }
    radarLut ??= buildRadarLut();
    let cancelled = false;
    const paint = { raster: rasterRef.current, codes: frame.codes, grid: g, lut: radarLut, opts: { edgeFadeDeg: 0.4, edgeBounds: fineBounds } };
    void paintInto(radarCanvasRef.current!, paint, () => !cancelled).then((drew) => {
      if (!drew) return;
      // a paused canvas source only re-uploads its texture while playing: play for one rendered frame
      const src = map.getSource('radar') as CanvasSource;
      src.play();
      map.once('render', () => src.pause());
      map.setLayoutProperty('radar', 'visibility', 'visible');
      redrape(map);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.radar, run.run_id]);

  // ------------------------------------------------------------ PM2.5 forecast field
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const pm = props.pm;
    if (!pm) {
      map.setLayoutProperty('pm25', 'visibility', 'none');
      map.setLayoutProperty('wind', 'visibility', 'visible');
      map.setPaintProperty('weather', 'raster-opacity', 0.88);
      redrape(map);
      return;
    }
    // the PM2.5 view has the map to itself: no weather colours, no wind arrows
    map.setLayoutProperty('wind', 'visibility', 'none');
    let cancelled = false;
    // onto the 2.2 km grid and through the same renderer as the weather: smooth, and only over Thailand
    loadStatic().then((statics) => {
      if (cancelled || !rasterRef.current) return;
      pmLutCache ??= pmLut();
      return paintUrl({
        raster: rasterRef.current,
        codes: resample(pm.field, pm.frame, run.fine_grid),
        grid: run.fine_grid,
        lut: pmLutCache,
        opts: { mask: statics.thai.codes, maskGrid: run.fine_grid, outsideAlpha: 0 },
      });
    }).then((url) => {
      if (!url) return;
      if (cancelled) return URL.revokeObjectURL(url);
      showLayer(map, 'pm25', url);
      map.setLayoutProperty('pm25', 'visibility', 'visible');
      map.setPaintProperty('weather', 'raster-opacity', 0);
      redrape(map);
    }).catch(() => undefined); // the next PM2.5 refresh tries again
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, props.pm, run.run_id]);

  // ------------------------------------------------------------ wind arrows
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const src = map.getSource('wind') as GeoJSONSource;
    if (layer.id !== 'wind' || !windLayer) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    let cancelled = false;
    const grid = res === 'fine' ? run.fine_grid : run.coarse_grid;
    const stride = res === 'fine' ? 12 : Math.max(1, Math.round((12 * run.fine_grid.dlat) / run.coarse_grid.dlat));
    Promise.all([api.layer(run.run_id, 'wind', index, res, false), api.layer(run.run_id, 'wind_dir', index, res, false)]).then(
      ([speed, dir]) => {
        if (cancelled) return;
        const features: GeoJSON.Feature[] = [];
        for (let iy = stride >> 1; iy < grid.ny; iy += stride) {
          for (let ix = stride >> 1; ix < grid.nx; ix += stride) {
            const k = iy * grid.nx + ix;
            features.push({
              type: 'Feature',
              properties: { speed: decode(layer.encoding, speed.codes[k]), dir: decode(windLayer.encoding, dir.codes[k]) },
              geometry: { type: 'Point', coordinates: [grid.lon0 + ix * grid.dlon, grid.lat0 + iy * grid.dlat] },
            });
          }
        }
        src.setData({ type: 'FeatureCollection', features });
      },
    ).catch(() => undefined); // the arrows stay as they were, like the colours when a layer fails
    return () => {
      cancelled = true;
    };
  }, [ready, run, layer, windLayer, index, res]);

  // ---------------------------------------------------------- selection pin
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (selected) {
      const el = document.createElement('div');
      el.className = 'pin';
      markerRef.current = newMarker(map, { element: el }).setLngLat([selected.lon, selected.lat]).addTo(map);
    }
  }, [selected, ready]);

  return (
    <div className={props.className} data-view={relief ? '3d' : '2d'} role="region" aria-label={props.ariaLabel}>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
      {noMap && (
        <div className="map-unavailable" role="note">
          <p>{t('mapUnavailable')}</p>
        </div>
      )}
      {hover && (
        <div className="map-tooltip" style={{ left: hover.x, top: hover.y }}>
          <b>{hover.text}</b>
          {hover.place && <span> · {hover.place}</span>}
          <span className="sr-only">{pick(layer)}</span>
        </div>
      )}
    </div>
  );
}

/** What MapLibre itself needs: a WebGL context (2, or 1 as its fallback). */
function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
