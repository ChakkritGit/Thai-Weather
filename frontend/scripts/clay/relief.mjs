/**
 * Renders the clay reliefs (relief.glsl), from the heights scripts/terrain bakes and the API's province outlines:
 *   public/hero-{light,dark}.webp         all of Thailand, for the home page
 *   public/clay/provinces/thailand.jpg    all of it lit, for the site's own share card
 *   public/clay/provinces/<slug>.jpg      each province lit among its neighbours, for its share cards and page (1080 px square)
 *
 *   PLAYWRIGHT=/path/to/node_modules/playwright node scripts/clay/relief.mjs [api-origin] [hero | slug ...]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const api = process.argv[2] ?? 'https://thai-weather.chakkritton.com';
const only = process.argv.slice(3);
const PUBLIC = new URL('../../public/', import.meta.url).pathname;
mkdirSync(`${PUBLIC}clay/provinces`, { recursive: true });
/** Zoom-0 world units the heights cover, their pixels and the metres of a white one (scripts/terrain/build.mjs). */
const SRC = { x: 392, y: 224, w: 17, h: 26, px: 128, top: 3400 };
const TURN = 0.2;
const TILT = 0.83; // the ground's depth on the picture, from relief.glsl's view

const wx = (lon) => ((lon + 180) / 360) * 512;
const wy = (lat) => ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 512;
const [geo, list] = await Promise.all(['geo/provinces', 'provinces'].map(async (p) => (await fetch(`${api}/api/v1/${p}`)).json()));
const shapes = geo.features.map((f) => ({
  id: f.id ?? f.properties.id,
  rings: (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat().map((r) => r.map(([x, y]) => [wx(x), wy(y)])),
}));

// heights in metres, softened as floats: the 13 m steps of the baked picture would show as terraces
const W = SRC.w * SRC.px;
const H = SRC.h * SRC.px;
const raw = await sharp(readFileSync(`${PUBLIC}terrain/v1/heights.webp`)).extractChannel(0).raw().toBuffer();
const metres = Float32Array.from(raw, (v) => (v / 255) * SRC.top);
function soften(src, sigma) {
  const r = Math.ceil(sigma * 3);
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b);
  const pass = (from, step, n, lines, stride) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++)
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let j = -r; j <= r; j++) v += from[l * stride + Math.min(n - 1, Math.max(0, i + j)) * step] * k[j + r];
        to[l * stride + i * step] = v / sum;
      }
    return to;
  };
  return pass(pass(src, 1, W, H, W), W, H, W, 1);
}

const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.evaluate((frag) => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  const prog = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const at = (n) => gl.getUniformLocation(prog, n);
  const texture = (unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  };
  texture(0);
  texture(1);
  gl.uniform1i(at('uHeights'), 0);
  gl.uniform1i(at('uMask'), 1);
  window.heights = async (data, w, h) => {
    const buf = await (await fetch(`data:application/octet-stream;base64,${data}`)).arrayBuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, new Float32Array(buf));
  };
  window.shoot = async (mask, w, h, u) => {
    const img = new Image();
    img.src = mask;
    await img.decode();
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    c.width = w;
    c.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(at('uRes'), w, h);
    for (const [k, v] of Object.entries(u)) {
      if (k === 'uLook') gl.uniform1i(at(k), v);
      else if (Array.isArray(v)) gl.uniform2fv(at(k), v);
      else gl.uniform1f(at(k), v);
    }
    // in strips: one draw this heavy would outlast the driver's patience
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < h; y += 90) {
      gl.scissor(0, y, w, 90);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();
    }
    return c.toDataURL('image/png').split(',')[1];
  };
}, readFileSync(new URL('./relief.glsl', import.meta.url), 'utf8'));

/** Land in red (borders at 70 %), the lit province in green, over `box` of the world. */
async function maskOf(box, pxW, lit) {
  const k = pxW / box.w;
  const pxH = Math.round(box.h * k);
  const near = shapes.filter((s) => s.rings.some((r) => r.some(([x, y]) => x > box.x - box.w && x < box.x + 2 * box.w && y > box.y - box.h && y < box.y + 2 * box.h)));
  const d = (s) => s.rings.map((r) => `M${r.map(([x, y]) => `${((x - box.x) * k).toFixed(1)} ${((y - box.y) * k).toFixed(1)}`).join('L')}Z`).join('');
  const line = Math.max(2.5, pxW / 420);
  const svg = (body) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pxW}" height="${pxH}"><rect width="100%" height="100%"/>${body}</svg>`), { unlimited: true });
  const land = near.map((s) => `<path d="${d(s)}" fill="#fff" stroke="#fff" stroke-width="2"/>`).join('');
  const lines = near.map((s) => `<path d="${d(s)}" fill="none" stroke="#b2b2b2" stroke-width="${line}"/>`).join('');
  const inner = `<defs><mask id="m"><rect width="100%" height="100%"/>${land}</mask></defs>`;
  const r = await svg(`${inner}${land}<g mask="url(#m)">${lines}</g>`).blur(1.2).extractChannel(0).toBuffer();
  const g = await svg(lit ? `<path d="${d(lit)}" fill="#fff"/>` : '').blur(1.2).extractChannel(0).toBuffer();
  const zero = await svg('').extractChannel(0).toBuffer();
  return `data:image/png;base64,${(await sharp(r).toColourspace('b-w').joinChannel([g, zero]).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer()).toString('base64')}`;
}

const box = (cx, cy, w, h) => ({ x: cx - w / 2, y: cy - h / 2, w, h });
const common = { uSrc0: [SRC.x, SRC.y], uSrcSize: [SRC.w, SRC.h], uTurn: TURN };
const shoot = async (mask, w, h, u) => Buffer.from(await page.evaluate(([m, a, b, o]) => window.shoot(m, a, b, o), [mask, w, h, u]), 'base64');

if (!only.length || only.includes('hero')) {
  await page.evaluate(([d, w, h]) => window.heights(d, w, h), [b64(soften(metres, 4.5)), W, H]);
  const all = box(SRC.x + SRC.w / 2, SRC.y + SRC.h / 2, SRC.w, SRC.h);
  const mask = await maskOf(all, 2040, null);
  const whole = { uCentre: [all.x + all.w / 2, all.y + all.h / 2], uMask0: [all.x, all.y], uMaskSize: [all.w, all.h], uLow: 0, uRange: 1700, uRelief: 0.1, uPlinth: 0.05, uLift: 0 };
  const lit = await maskOf(all, 2040, { rings: shapes.flatMap((s) => s.rings) });
  const card = await shoot(lit, 1080, 1080, { ...common, ...whole, uLook: 2, uAt: [0, 0], uUnits: 12.6, uRelief: 0.09, uPlinth: 0.04 });
  await sharp(card).removeAlpha().jpeg({ quality: 86, mozjpeg: true }).toFile(`${PUBLIC}clay/provinces/thailand.jpg`);
  for (const [name, uLook] of [['light', 0], ['dark', 1]]) {
    const png = await shoot(mask, 1200, 1500, { ...common, ...whole, uLook, uAt: [0, 0], uUnits: 8.4 });
    const { data } = await sharp(png).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 4 }).toBuffer({ resolveWithObject: true });
    const out = await sharp(data).resize({ width: 900, withoutEnlargement: true }).webp({ quality: 84, alphaQuality: 90, effort: 6 }).toFile(`${PUBLIC}hero-${name}.webp`);
    console.log(`hero-${name}`, `${out.width}x${out.height}`, `${(out.size / 1024).toFixed(0)} KB`);
  }
}

const slug = (p) => p.name_en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const todo = list.provinces.filter((p) => !only.length || only.includes(slug(p)));
if (todo.length) await page.evaluate(([d, w, h]) => window.heights(d, w, h), [b64(soften(metres, 1.6)), W, H]);
let bytes = 0;
for (const p of todo) {
  const lit = shapes.find((s) => s.id === p.id);
  // the mainland alone frames the picture: a far island would shrink a province to a corner
  const area = (r) => Math.abs(r.reduce((a, [x, y], i) => a + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * y, 0) / 2);
  const biggest = Math.max(...lit.rings.map(area));
  const frame = lit.rings.filter((r) => area(r) > biggest * 0.12).flat();
  const seen = frame.map(([x, y]) => [x * Math.cos(TURN) + y * Math.sin(TURN), (-x * Math.sin(TURN) + y * Math.cos(TURN)) * TILT]);
  const [x0, x1] = [Math.min(...seen.map((q) => q[0])), Math.max(...seen.map((q) => q[0]))];
  const [y0, y1] = [Math.min(...seen.map((q) => q[1])), Math.max(...seen.map((q) => q[1]))];
  const units = Math.max((x1 - x0) / 1.34, (y1 - y0) / 1.18);
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2 / TILT];
  const centre = [mx * Math.cos(TURN) - my * Math.sin(TURN), mx * Math.sin(TURN) + my * Math.cos(TURN)];
  const hs = [];
  const inside = lit.rings.flat();
  const [bx0, bx1, by0, by1] = [Math.min(...inside.map((q) => q[0])), Math.max(...inside.map((q) => q[0])), Math.min(...inside.map((q) => q[1])), Math.max(...inside.map((q) => q[1]))];
  for (let y = Math.floor((by0 - SRC.y) * SRC.px); y < (by1 - SRC.y) * SRC.px; y++) for (let x = Math.floor((bx0 - SRC.x) * SRC.px); x < (bx1 - SRC.x) * SRC.px; x++) hs.push(metres[y * W + x]);
  hs.sort((a, b) => a - b);
  const low = hs[Math.floor(hs.length * 0.05)];
  const range = Math.max(420, hs[Math.floor(hs.length * 0.995)] - low);
  const win = box(...centre, 2.4 * units, 3 * units);
  const png = await shoot(await maskOf(win, 1800, lit), 1080, 1080, { ...common, uLook: 2, uCentre: centre, uAt: [0, -0.05], uMask0: [win.x, win.y], uMaskSize: [win.w, win.h], uUnits: units, uLow: low, uRange: range, uRelief: 0.18, uPlinth: 0.07, uLift: 0.075 });
  const out = await sharp(png).removeAlpha().jpeg({ quality: 80, mozjpeg: true }).toFile(`${PUBLIC}clay/provinces/${slug(p)}.jpg`);
  bytes += out.size;
  if (only.length) console.log(slug(p), `low ${low.toFixed(0)} range ${range.toFixed(0)}`);
}
console.log(`${todo.length} provinces, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
await browser.close();
