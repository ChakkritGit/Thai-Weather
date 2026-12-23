/**
 * Bakes public/geo/around-v1.json: the countries round Thailand, far enough out that a full-screen map never shows
 * where the data stops (the API's own outlines end just past the forecast grid).
 *
 *   node scripts/geo/build.mjs <ne_10m_admin_0_countries.geojson>
 *
 * Source: Natural Earth 10m (public domain), the file the API's outlines come from.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [WEST, SOUTH, EAST, NORTH] = [76, -8, 126, 34];
/** Degrees: as fine as the API's outlines near Thailand, coarser where the map is never close. */
const TOLERANCE = { near: 0.012, far: 0.06 };
const isNear = ([lon, lat]) => lon > 94 && lon < 109 && lat > 3.5 && lat < 23;
const MIN_RING = 0.004; // square degrees: smaller islands are specks

const src = process.argv[2];
if (!src) throw new Error('usage: build.mjs <ne_10m_admin_0_countries.geojson>');

/** Sutherland-Hodgman against the box, one side after another. */
function clip(ring) {
  const sides = [
    [0, WEST, 1],
    [0, EAST, -1],
    [1, SOUTH, 1],
    [1, NORTH, -1],
  ];
  let out = ring;
  for (const [axis, at, sign] of sides) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[(i + input.length - 1) % input.length];
      const b = input[i];
      const ina = (a[axis] - at) * sign >= 0;
      const inb = (b[axis] - at) * sign >= 0;
      if (ina !== inb) {
        const t = (at - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (inb) out.push(b);
    }
  }
  return out;
}

/** Douglas-Peucker, with the tolerance of the place it is in. */
function simplify(ring) {
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = ring[i];
      const d = (a === 0 && b === ring.length - 1 ? Math.hypot(x - ax, y - ay) : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / len) / (isNear(ring[i]) ? TOLERANCE.near : TOLERANCE.far);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > 1) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return ring.filter((_, i) => keep[i]);
}

const area = (r) => Math.abs(r.reduce((s, [x, y], i) => s + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2);
const round = ([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];

const features = [];
for (const f of JSON.parse(readFileSync(src, 'utf8')).features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const kept = [];
  for (const poly of polys) {
    const rings = poly
      .map((r) => clip(r.slice(0, -1)))
      .filter((r) => r.length > 2 && area(r) > MIN_RING)
      .map((r) => simplify([...r, r[0]]).map(round))
      .filter((r) => r.length > 3);
    if (rings.length) kept.push(rings);
  }
  if (kept.length) features.push({ type: 'Feature', properties: { code: f.properties.ADM0_A3 }, geometry: { type: 'MultiPolygon', coordinates: kept } });
}
mkdirSync(new URL('../../public/geo/', import.meta.url), { recursive: true });
const out = JSON.stringify({ type: 'FeatureCollection', features });
writeFileSync(new URL('../../public/geo/around-v1.json', import.meta.url), out);
console.log(`${features.length} countries, ${(out.length / 1024).toFixed(0)} KB`);
