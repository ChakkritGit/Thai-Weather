/**
 * Renders the clay pictures (scene.glsl) in a headless Chromium with a GPU:
 *   public/clay/<code>[-night].webp   the weather conditions, 144 px (48 px at 3x), transparent
 *   public/clay/card/<code>[-night].png   the same for the share pictures, 288 px (satori reads no WebP)
 *   public/app-icons/*, public/apple-touch-icon*.png   the app icon (bump ICON_VERSION after a change)
 *
 *   PLAYWRIGHT=/path/to/node_modules/playwright node scripts/clay/render.mjs [out-dir]
 *
 * With an out-dir the files go there instead of public/, to look at a change first.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? 'playwright');
const PUBLIC = process.argv[2] ?? new URL('../../public/', import.meta.url).pathname;
const SCENE = readFileSync(new URL('./scene.glsl', import.meta.url), 'utf8');

const big = { sunAt: [0, 0, 0], sunR: 0.5 };
const behind = { sunAt: [-0.36, 0.34, 0], sunR: 0.37 };
const front = { cloud: 1, cloudAt: [0.06, -0.18, 1] };
const high = { cloud: 1, cloudAt: [0, 0.27, 1] };
const far = { back: 1, backAt: [0.38, 0.34, 0.66] };
/** What each condition is made of; `night` swaps the sun for the moon. */
const CONDITIONS = {
  clear: { sky: big },
  mostly_clear: { sky: { sunAt: [-0.16, 0.18, 0], sunR: 0.44 }, cloud: 1, cloudAt: [0.36, -0.44, 0.62] },
  partly_cloudy: { sky: behind, ...front },
  mostly_cloudy: { sky: { sunAt: [-0.46, 0.36, 0], sunR: 0.31 }, ...front, ...far },
  cloudy: { ...front, ...far },
  fog: { fog: 1 },
  drizzle: { ...high, drops: 2 },
  rain: { ...high, drops: 3 },
  heavy_rain: { ...high, back: 1, backAt: [0.36, 0.6, 0.6], drops: 4 },
  thunderstorm: { ...high, bolt: 1, drops: 2 },
};

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage();
await page.evaluate((frag) => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  window.shoot = (size, s) => {
    c.width = c.height = size;
    gl.viewport(0, 0, size, size);
    const i = (n, v) => gl.uniform1i(gl.getUniformLocation(prog, n), v ?? 0);
    const v3 = (n, v) => gl.uniform3fv(gl.getUniformLocation(prog, n), v ?? [0, 0, 1]);
    gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), size, size);
    gl.uniform2fv(gl.getUniformLocation(prog, 'uShift'), s.shift ?? [0, 0]);
    i('uDark', s.dark); i('uSun', s.sun); i('uMoon', s.moon); i('uCloud', s.cloud); i('uBack', s.back); i('uDrops', s.drops); i('uBolt', s.bolt); i('uFog', s.fog); i('uIcon', s.icon);
    v3('uCloudAt', s.cloudAt); v3('uBackAt', s.backAt); v3('uSunAt', s.sunAt);
    gl.uniform1f(gl.getUniformLocation(prog, 'uSunR'), s.sunR ?? 0.5);
    gl.uniform1f(gl.getUniformLocation(prog, 'uZoom'), s.zoom ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return c.toDataURL('image/png').split(',')[1];
  };
}, SCENE);
const shoot = async (size, s) => Buffer.from(await page.evaluate(([n, o]) => window.shoot(n, o), [size, s]), 'base64');
const to = (name) => {
  const file = join(PUBLIC, name);
  mkdirSync(dirname(file), { recursive: true });
  return file;
};

for (const [code, { sky, ...parts }] of Object.entries(CONDITIONS)) {
  for (const night of [false, true]) {
    const png = await shoot(576, { ...parts, ...sky, sun: sky && !night ? 1 : 0, moon: sky && night ? 1 : 0 });
    await sharp(png).resize(144, 144, { kernel: 'lanczos3' }).webp({ quality: 88, alphaQuality: 95, effort: 6 }).toFile(to(`clay/${code}${night ? '-night' : ''}.webp`));
    await sharp(png).resize(288, 288, { kernel: 'lanczos3' }).png({ palette: true, quality: 90, effort: 10 }).toFile(to(`clay/card/${code}${night ? '-night' : ''}.png`));
  }
}

const icon = await shoot(1024, { icon: 1, dark: Number(process.env.DARK ?? 0) });
const opaque = () => sharp(icon).removeAlpha();
await opaque().resize(768).jpeg({ quality: 90 }).toFile(to('app-icons/art-768.jpg'));
for (const [name, size] of [['app-icons/icon-32.png', 32], ['app-icons/icon-192.png', 192], ['app-icons/icon-512.png', 512], ['apple-touch-icon.png', 180], ['apple-touch-icon-precomposed.png', 180], ['apple-touch-icon-240x240.png', 240], ['apple-touch-icon-240x240-precomposed.png', 240]])
  await opaque().resize(size).png({ compressionLevel: 9 }).toFile(to(name));
await opaque().resize(228).webp({ quality: 88 }).toFile(to('app-icons/mark-228.webp'));
// a maskable icon keeps its art inside the middle 80 %: the same scene, seen from further away
await sharp(await shoot(1024, { icon: 1, dark: Number(process.env.DARK ?? 0), zoom: 0.8 })).removeAlpha().resize(512).png({ compressionLevel: 9 }).toFile(to('app-icons/maskable-512.png'));
await browser.close();
console.log('done');
