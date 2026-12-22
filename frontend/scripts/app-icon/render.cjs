// Render the frosted-glass app icon (art.html) to every static PNG in public/.
// Needs a Playwright install: PLAYWRIGHT=/path/to/node_modules/playwright node scripts/app-icon/render.cjs
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const pub = path.join(__dirname, '../../public');
const JOBS = [
  [32, 'small', 'app-icons/icon-32.png'],
  [192, 'full', 'app-icons/icon-192.png'],
  [512, 'full', 'app-icons/icon-512.png'],
  [512, 'maskable', 'app-icons/maskable-512.png'],
  [180, 'full', 'apple-touch-icon.png'],
  [180, 'full', 'apple-touch-icon-precomposed.png'],
  [240, 'full', 'apple-touch-icon-240x240.png'],
  [240, 'full', 'apple-touch-icon-240x240-precomposed.png'],
  [768, 'full', 'app-icons/art-768.png'],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [size, mode, out] of JOBS) {
    await page.setViewportSize({ width: size, height: size });
    await page.goto(`file://${__dirname}/art.html?s=${size}&m=${mode}`);
    await page.waitForTimeout(150);
    await page.locator('#c').screenshot({ path: path.join(pub, out) });
  }
  await browser.close();
  // the splash's mark: 6 KB where the 192 px PNG was 39
  await require('sharp')(path.join(pub, 'app-icons/icon-512.png'))
    .resize(228, 228)
    .webp({ quality: 92, smartSubsample: true, effort: 6 })
    .toFile(path.join(pub, 'app-icons/mark-228.webp'));
  // satori embeds the art in splash screens and OG cards; a JPEG keeps that data URI small
  const art = path.join(pub, 'app-icons/art-768.png');
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', art, '--out', art.replace('.png', '.jpg')]);
  require('node:fs').unlinkSync(art);
})();
