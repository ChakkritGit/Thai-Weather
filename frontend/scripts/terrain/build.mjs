/**
 * Bakes the 3D map's height tiles into public/terrain/<version>/{z}/{x}/{y}.webp (z 5-8, 256 px, terrarium encoding).
 *
 *   node scripts/terrain/build.mjs <cache-dir> [api-origin]
 *
 * And, for the map without WebGL (lib/flatRelief.ts), the same model as two grey pictures over Thailand: heights.webp
 * (0-255 = 0-TOP metres) and shade.webp (light from the north-west, 128 = level ground).
 *
 * Source: AWS Terrain Tiles (SRTM/GMTED, credited on the map), kept in <cache-dir>. Thailand stands on a plinth, so its
 * edge reads as a cut model; the neighbours lie low around it, and the sea is flat. Heights are rounded to 4 m, which
 * halves the files and cannot be seen.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const VERSION = 'v1';
const [cache, api = 'https://thai-weather.chakkritton.com'] = process.argv.slice(2);
if (!cache) throw new Error('usage: build.mjs <cache-dir> [api-origin]');
const OUT = new URL(`../../public/terrain/${VERSION}/`, import.meta.url).pathname;
const [WEST, SOUTH, EAST, NORTH] = [95.8, 4.3, 107.6, 21.6];
const Z = 8;
const MIN_Z = 5;
const PX = 256;
/** The plinth under Thailand and the scale of the land around it, metres and share. */
const PLINTH = 700;
const ABROAD = { base: 60, scale: 0.3 };
const STEP = 4;

const n = 2 ** Z;
const tx = (lon) => ((lon + 180) / 360) * n;
const ty = (lat) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n;
// whole tiles of the lowest zoom, so every level is complete
const snap = 2 ** (Z - MIN_Z);
const x0 = Math.floor(tx(WEST) / snap) * snap;
const x1 = Math.ceil(tx(EAST) / snap) * snap;
const y0 = Math.floor(ty(NORTH) / snap) * snap;
const y1 = Math.ceil(ty(SOUTH) / snap) * snap;
const W = (x1 - x0) * PX;
const H = (y1 - y0) * PX;

mkdirSync(cache, { recursive: true });
async function source(x, y) {
  const file = join(cache, `${Z}-${x}-${y}.png`);
  if (!existsSync(file)) {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);
    if (!r.ok) throw new Error(`${r.status} for ${Z}/${x}/${y}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return sharp(file).removeAlpha().raw().toBuffer();
}

const elev = new Float32Array(W * H);
const jobs = [];
for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) jobs.push([x, y]);
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let job; (job = jobs.pop()); ) {
      const [x, y] = job;
      const d = await source(x, y);
      for (let j = 0; j < PX; j++)
        for (let i = 0; i < PX; i++) {
          const k = (j * PX + i) * 3;
          elev[((y - y0) * PX + j) * W + (x - x0) * PX + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
        }
    }
  }),
);

/** 0-255 where the outlines cover the mosaic. */
async function mask(geo, keep = () => true) {
  const path = [];
  for (const f of geo.features.filter(keep)) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) for (const ring of poly) path.push(`M${ring.map(([lon, lat]) => `${((tx(lon) - x0) * PX).toFixed(1)} ${((ty(lat) - y0) * PX).toFixed(1)}`).join('L')}Z`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path fill="#fff" stroke="#fff" stroke-width="1.5" d="${path.join('')}"/></svg>`;
  return sharp(Buffer.from(svg), { limitInputPixels: false }).flatten({ background: '#000' }).extractChannel(0).raw().toBuffer();
}
const thai = await mask(await (await fetch(`${api}/api/v1/geo/provinces`)).json());
const land = await mask(JSON.parse(readFileSync(new URL('../../public/geo/around-v1.json', import.meta.url), 'utf8')), (f) => f.properties.code !== 'THA');
/** The tiles stop at the mosaic's edge, where the map is flat: the land abroad sinks to it over the last tile. */
const rim = (k) => {
  const d = Math.min(k % W, W - 1 - (k % W), Math.floor(k / W), H - 1 - Math.floor(k / W)) / PX;
  const t = Math.min(1, d);
  return t * t * (3 - 2 * t);
};

let level = new Float32Array(W * H);
for (let k = 0; k < level.length; k++) {
  const e = Math.max(0, elev[k]);
  const abroad = land[k] ? (ABROAD.base + e * ABROAD.scale) * rim(k) : 0;
  const t = thai[k] / 255;
  level[k] = abroad + (PLINTH + e - abroad) * t;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
{
  // whole zoom-0 world units (512 round the globe, 128 px each here), as lib/flatRelief.ts places them: keep in step
  const TOP = 3400;
  const [ux0, uy0, ux1, uy1] = [392, 224, 409, 250];
  const w = (ux1 - ux0) * 128;
  const h = (uy1 - uy0) * 128;
  const at = (x, y) => level[Math.min(H - 1, Math.max(0, uy0 * 128 - y0 * PX + y)) * W + Math.min(W - 1, Math.max(0, ux0 * 128 - x0 * PX + x))];
  const heights = Buffer.alloc(w * h);
  const shade = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      heights[y * w + x] = Math.round((at(x, y) / TOP) * 255);
      const slope = (at(x + 2, y) - at(x - 2, y) + at(x, y + 2) - at(x, y - 2)) / 900;
      shade[y * w + x] = Math.round(128 + 96 * Math.tanh(slope));
    }
  const grey = (data, name, opts) => sharp(data, { raw: { width: w, height: h, channels: 1 } }).webp({ effort: 6, ...opts }).toFile(join(OUT, name));
  await grey(heights, 'heights.webp', { quality: 90 });
  await grey(shade, 'shade.webp', { quality: 78 });
}
let bytes = 0;
let count = 0;
for (let z = Z, w = W, h = H, tx0 = x0, ty0 = y0; z >= MIN_Z; z--) {
  const tasks = [];
  for (let y = 0; y < h / PX; y++)
    for (let x = 0; x < w / PX; x++)
      tasks.push(async () => {
        const rgb = Buffer.alloc(PX * PX * 3);
        for (let j = 0; j < PX; j++)
          for (let i = 0; i < PX; i++) {
            const v = Math.round(level[(y * PX + j) * w + x * PX + i] / STEP) * STEP + 32768;
            const k = (j * PX + i) * 3;
            rgb[k] = v >> 8;
            rgb[k + 1] = v & 255;
          }
        const dir = `${OUT}${z}/${tx0 + x}/`;
        mkdirSync(dir, { recursive: true });
        const file = await sharp(rgb, { raw: { width: PX, height: PX, channels: 3 } }).webp({ lossless: true, effort: 6 }).toBuffer();
        writeFileSync(`${dir}${ty0 + y}.webp`, file);
        bytes += file.length;
        count++;
      });
  await Promise.all(Array.from({ length: 8 }, async () => { for (let t; (t = tasks.pop()); ) await t(); }));
  // the next level down: the mean of four
  const nw = w / 2;
  const nh = h / 2;
  const next = new Float32Array(nw * nh);
  for (let j = 0; j < nh; j++)
    for (let i = 0; i < nw; i++) {
      const k = j * 2 * w + i * 2;
      next[j * nw + i] = (level[k] + level[k + 1] + level[k + w] + level[k + w + 1]) / 4;
    }
  level = next;
  w = nw; h = nh; tx0 /= 2; ty0 /= 2;
}
console.log(`${count} tiles, ${(bytes / 1e6).toFixed(1)} MB, z${Z} x ${x0}-${x1 - 1} y ${y0}-${y1 - 1}, highest ${Math.max(...[...Array(H).keys()].map((j) => elev.subarray(j * W, (j + 1) * W).reduce((a, b) => Math.max(a, b), 0))).toFixed(0)} m`);
