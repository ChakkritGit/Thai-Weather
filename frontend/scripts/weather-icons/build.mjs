// The forecast's condition icons (ConditionArt.tsx, frosted line art; the site itself shows the clay ones, scripts/clay) as files other apps can use with the public API:
// public/weather-icons/{light,dark}/{code}[-night].svg, the site's colours written into each one, and PNGs at 64, 128
// and 256 px beside them. Run after changing the icons, then commit public/weather-icons:
//   PLAYWRIGHT=/path/to/node_modules/playwright node scripts/weather-icons/build.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const out = path.join(root, 'public/weather-icons');

const CODES = ['clear', 'mostly_clear', 'partly_cloudy', 'mostly_cloudy', 'cloudy', 'fog', 'drizzle', 'rain', 'heavy_rain', 'thunderstorm'];
const SIZES = [64, 128, 256];

/** The .cond-* rules of src/design/base.css with the theme's tokens filled in, as SVG attributes. */
const THEMES = {
  light: { muted: '#536175', surface: '#ffffff', frostA: 0.85, frostB: 0.5 },
  dark: { muted: '#b2bfcc', surface: '#181d25', frostA: 0.6, frostB: 0.28 },
};
const rules = (t) => ({
  'cond-icon': { fill: 'none', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
  'cond-sun': { stroke: '#f2a516', fill: 'rgba(242,165,22,0.22)' },
  'cond-moon': { stroke: '#9aa6ff', fill: 'rgba(154,166,255,0.25)' },
  'cond-cloud': { stroke: t.muted, fill: t.surface },
  'cond-cloud--back': { fill: 'none', opacity: 0.7 },
  'cond-cloud--glass': { fill: 'none', 'stroke-width': 1.4, 'stroke-opacity': 0.85 },
  'cond-rain': { stroke: '#2f8fd8' },
  'cond-rain--heavy': { 'stroke-width': 2.1 },
  'cond-bolt': { stroke: '#f2a516', 'stroke-width': 1.9, fill: 'none' },
  'cond-glass-base': { fill: t.surface },
  'cond-frost-a': { 'stop-opacity': t.frostA },
  'cond-frost-b': { 'stop-opacity': t.frostB },
});

/** `markup` with each class turned into the attributes its rules set, later classes winning. */
function inline(markup, theme) {
  const table = rules(THEMES[theme]);
  let svg = markup.replace(/<(\w+)([^>]*?) class="([^"]+)"/g, (_, tag, rest, classes) => {
    const attrs = {};
    for (const name of classes.split(/\s+/)) Object.assign(attrs, table[name]);
    // an attribute already on the element (a gradient stop's colour) stays
    for (const key of Object.keys(attrs)) if (new RegExp(`\\s${key}="`).test(rest)) delete attrs[key];
    return `<${tag}${rest}${Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}`;
  });
  // `.cond-sun path { fill: none }`: the rays
  svg = svg.replace(/(<g[^>]*stroke="#f2a516"[^>]*><circle[^>]*>(?:<\/circle>)?<path)/g, '$1 fill="none"');
  return svg
    .replace(/ (role|aria-hidden|aria-label)="[^"]*"/g, '')
    .replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
}

const server = await createServer({ configFile: path.join(root, 'vitest.config.ts'), root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
const { ConditionArt } = await server.ssrLoadModule('/scripts/weather-icons/ConditionArt.tsx');
const { renderToStaticMarkup } = await import('react-dom/server');
const { createElement } = await import('react');

rmSync(out, { recursive: true, force: true });
const files = [];
for (const theme of Object.keys(THEMES)) {
  mkdirSync(path.join(out, theme), { recursive: true });
  for (const code of CODES)
    for (const night of [false, true]) {
      const name = `${code}${night ? '-night' : ''}`;
      const svg = inline(renderToStaticMarkup(createElement(ConditionArt, { code, night, size: 64 })), theme);
      writeFileSync(path.join(out, theme, `${name}.svg`), `${svg}\n`);
      files.push([theme, name, svg]);
    }
}
await server.close();

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  for (const [theme, name, svg] of files) {
    mkdirSync(path.join(out, theme, String(size)), { recursive: true });
    const sized = svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
    await page.setContent(`<body style="margin:0;background:transparent">${sized}</body>`);
    await page.locator('svg').screenshot({ path: path.join(out, theme, String(size), `${name}.png`), omitBackground: true });
  }
}
await browser.close();
console.log(`${files.length} SVG and ${files.length * SIZES.length} PNG in public/weather-icons`);
