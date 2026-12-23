import type { Map as MLMap } from 'maplibre-gl';

/**
 * The map in 3D: Thailand as a cut relief model (scripts/terrain bakes its height tiles), lit from the north-west, with
 * the same weather, radar and borders draped over it. MapLibre's own terrain does the drawing; the Canvas 2D stand-in
 * (lib/flatMap.ts, no WebGL) has none.
 */
const TILES = '/terrain/v1/{z}/{x}/{y}.webp';
const DEM = { type: 'raster-dem' as const, tileSize: 256, minzoom: 5, maxzoom: 8, encoding: 'terrarium' as const, bounds: [90, 1.41, 112.5, 21.94] as [number, number, number, number] };

export const PITCH = 52;
export const BEARING = -14;
/** Below this zoom the whole country is in view, and standing up brings it closer by LEAN. */
const NATIONAL = 5.8;
const LEAN = 0.55;

/** Mountains 2.5 km high are lost on a country 1600 km long: heights are drawn larger, less so as the map comes near. */
export const exaggeration = (zoom: number) => Math.min(40, Math.max(1.5, 30 * 2 ** (-(zoom - 5.5) * 0.85)));

export interface Look3d {
  sky: string;
  haze: string;
  shadow: string;
  light: string;
}

/** Adds the relief's shading above `under` and below the lines; drawn only in 3D. */
export function addRelief(map: MLMap, before: string) {
  const tiles = [new URL(TILES, location.href).href.replaceAll('%7B', '{').replaceAll('%7D', '}')];
  map.addSource('dem', { ...DEM, tiles });
  // its own copy: MapLibre asks for one source per use, terrain and shading want different tiles
  map.addSource('dem-shade', { ...DEM, tiles });
  map.addLayer(
    {
      id: 'relief',
      type: 'hillshade',
      source: 'dem-shade',
      layout: { visibility: 'none' },
      paint: { 'hillshade-method': 'combined', 'hillshade-illumination-anchor': 'map', 'hillshade-illumination-direction': 315, 'hillshade-exaggeration': 0.7 },
    },
    before,
  );
  map.addLayer({ id: 'redrape', type: 'background', paint: { 'background-opacity': 0 } }, before);
}

/**
 * MapLibre keeps the ground's drawn tiles until a source or the set of visible layers changes, so in 3D a new colour,
 * opacity or canvas frame alone would never show. Turning an empty layer on or off changes that set.
 */
export function redrape(map: MLMap) {
  if (!map.getLayer('redrape')) return; // the software map draws every frame anew
  map.setLayoutProperty('redrape', 'visibility', map.getLayoutProperty('redrape', 'visibility') === 'none' ? 'visible' : 'none');
}

export function paintRelief(map: MLMap, look: Look3d) {
  map.setPaintProperty('relief', 'hillshade-shadow-color', look.shadow);
  map.setPaintProperty('relief', 'hillshade-highlight-color', look.light);
  map.setPaintProperty('relief', 'hillshade-accent-color', look.shadow);
  map.setSky({ 'sky-color': look.sky, 'horizon-color': look.haze, 'fog-color': look.haze, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.35, 'atmosphere-blend': 0 });
}

/** Leaning back takes a third off the country's height: while all of it is in view, it comes closer by as much. */
export function lean(map: Pick<MLMap, 'getZoom' | 'getContainer'>, back = false) {
  const by = map.getContainer().clientWidth > 860 ? LEAN : LEAN / 6;
  return map.getZoom() < NATIONAL + (back ? by : 0) ? (back ? -by : by) : 0;
}

/** Stands the map up in 3D, or lays it flat again; returns the undo of what it listens to. */
export function stand(map: MLMap, still: boolean): () => void {
  map.setMaxPitch(72);
  map.setTerrain({ source: 'dem', exaggeration: exaggeration(map.getZoom()) });
  map.setLayoutProperty('relief', 'visibility', 'visible');
  map.setLayoutProperty('hillshade', 'visibility', 'none');
  map.dragRotate.enable();
  map.touchZoomRotate.enableRotation();
  map.touchPitch.enable();
  // in place: setTerrain() would drop every height tile and draw a flat frame on each step of a zoom
  const scale = () => {
    const terrain = map.terrain as unknown as { exaggeration: number; coverage: { exaggeration: number }; resetElevationCache(): void } | null;
    if (!terrain) return;
    terrain.exaggeration = terrain.coverage.exaggeration = exaggeration(map.getZoom());
    terrain.resetElevationCache();
  };
  map.on('zoom', scale);
  // the whole country in view: laying the map flat goes back to exactly this, however it was turned meanwhile
  const home = lean(map) ? { center: map.getCenter(), zoom: map.getZoom() } : null;
  // the near south grows as the far north shrinks: lifted by so much the country stays in the middle of its room
  const pad = map.getPadding();
  const box = map.getContainer();
  const lift = home ? (box.clientHeight - (pad.top ?? 0) - (pad.bottom ?? 0)) * (box.clientWidth > 860 ? 0.105 : 0.037) : 0;
  map.easeTo({ pitch: PITCH, bearing: BEARING, duration: still ? 0 : 1100, zoom: map.getZoom() + lean(map), ...(home && { center: home.center, offset: [0, -lift] as [number, number] }) });
  return () => {
    map.off('zoom', scale);
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.touchPitch.disable();
    const flat = () => {
      map.setTerrain(null);
      map.setMaxPitch(60);
      map.setLayoutProperty('relief', 'visibility', 'none');
      map.setLayoutProperty('hillshade', 'visibility', 'visible');
    };
    const back = lean(map, true);
    map.easeTo({ pitch: 0, bearing: 0, duration: still ? 0 : 700, ...(back && home ? home : { zoom: map.getZoom() + back }) });
    if (still) flat();
    else map.once('moveend', flat);
  };
}
