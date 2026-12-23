import type { Capture } from './captureMap';
import { temperatureColumns } from './temperatureColumns';

/** A phone-high picture for a story (Instagram, Facebook, LINE): the place's map or clay relief under its forecast. */
export const STORY = { width: 1080, height: 1920 };

export interface StoryFacts {
  place: string;
  /** date and hour */
  when: string;
  temp: number;
  /** public/clay/card/<picture>.png */
  sky: { picture: string; label: string };
  stats: { label: string; value: string }[];
  /** hourly temperature from the picture's hour on, and the clock hour of the first */
  hours: { temp: number[]; from: number };
  alert?: { severity: 1 | 2 | 3; text: string };
  brand: string;
}

const INK = '#fbf8f4';
const MUTED = '#cfc5b8';
const GROUND = '19, 17, 15';
const LIVE = '#ff6a2b';
const ALERT = { 1: ['#fde68a', '#5c4300'], 2: ['#ffb27a', '#5a2400'], 3: ['#dc2626', '#ffffff'] } as const;
const LEFT = 76;
const WIDE = STORY.width - 2 * LEFT;

const image = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

/** `back`: the map around the place, or the address of a province's clay relief (a square). */
export async function drawStory(back: Capture | string, d: StoryFacts): Promise<Blob> {
  const { width: W, height: H } = STORY;
  const style = getComputedStyle(document.documentElement);
  const sans = style.getPropertyValue('--font-family-sans');
  const figures = style.getPropertyValue('--font-family-display');
  const columns = temperatureColumns(d.hours.temp, 150, WIDE / 24.3);
  const [mark, sky, bars, relief] = await Promise.all([
    image('/app-icons/icon-192.png'),
    image(`/clay/card/${d.sky.picture}.png`),
    image(columns.src),
    typeof back === 'string' ? image(back) : null,
    document.fonts.load(`500 100px ${figures}`, '0123456789°%:–'),
    document.fonts.load(`700 100px ${sans}`, `${d.place}${d.sky.label}Aa`),
    document.fonts.load(`400 40px ${sans}`, `${d.when}${d.stats.map((s) => s.label).join('')}Aa`),
  ]);

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `rgb(${GROUND})`;
  ctx.fillRect(0, 0, W, H);
  if (typeof back === 'string') ctx.drawImage(relief!, 0, 330, W, W);
  else {
    ctx.drawImage(back.canvas, 0, 0, W, H);
    for (const [y0, y1, stops] of [[0, 640, [0.92, 0.7, 0]], [930, H, [0, 0.9, 0.97]]] as const) {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      stops.forEach((a, i) => g.addColorStop([0, y0 ? 0.3 : 0.55, 1][i], `rgba(${GROUND}, ${a})`));
      ctx.fillStyle = g;
      ctx.fillRect(0, y0, W, y1 - y0);
    }
    pin(ctx, back.x, back.y);
  }

  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  };
  /** the largest size up to `size` at which the text fits */
  const fit = (s: string, size: number, room: number, font: (px: number) => string) => {
    ctx.font = font(size);
    return font(Math.floor(size * Math.min(1, room / ctx.measureText(s).width)));
  };

  // Instagram keeps its own controls over the top 14 % and the bottom 20 %: every word stays between them
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(LEFT, 262, 60, 60, 14);
  ctx.clip();
  ctx.drawImage(mark, LEFT, 262, 60, 60);
  ctx.restore();
  text(d.brand, LEFT + 78, 306, `700 38px ${sans}`, INK);
  text(d.place, LEFT, 444, fit(d.place, 112, WIDE, (px) => `700 ${px}px ${sans}`), INK);
  text(d.when, LEFT, 516, `400 40px ${sans}`, MUTED);
  if (d.alert) {
    const [bg, fg] = ALERT[d.alert.severity];
    ctx.font = `700 34px ${sans}`;
    const w = ctx.measureText(d.alert.text).width + 52;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(W - LEFT - w, 262, w, 60, 30);
    ctx.fill();
    text(d.alert.text, W - LEFT - w / 2, 304, `700 34px ${sans}`, fg, 'center');
  }

  const temp = `${Math.round(d.temp)}°`;
  const tw = text(temp, LEFT - 6, 1250, `500 330px ${figures}`, INK);
  ctx.drawImage(sky, LEFT + tw + 24, 1000, 210, 210);
  text(d.sky.label, LEFT + tw + 129, 1244, fit(d.sky.label, 42, 260, (px) => `700 ${px}px ${sans}`), INK, 'center');

  d.stats.forEach((s, i) => {
    const x = LEFT + (i * WIDE) / d.stats.length;
    text(s.value, x, 1366, `500 86px ${figures}`, INK);
    text(s.label, x, 1412, fit(s.label, 32, WIDE / d.stats.length - 20, (px) => `400 ${px}px ${sans}`), MUTED);
  });
  ctx.drawImage(bars, LEFT, 1446, columns.width, columns.height);
  for (let i = 0; i < d.hours.temp.length; i += 6) text(`${String((d.hours.from + i) % 24).padStart(2, '0')}:00`, LEFT + (i * WIDE) / 24.3, 1640, `500 38px ${figures}`, i ? MUTED : LIVE);
  text(location.host, W / 2, 1760, `400 32px ${sans}`, MUTED, 'center');

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/jpeg', 0.92));
}

/** A lit post on the place, as the map's own alert pins. */
function pin(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 120);
  glow.addColorStop(0, 'rgba(255, 106, 43, 0.55)');
  glow.addColorStop(1, 'rgba(255, 106, 43, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 120, y - 120, 240, 240);
  ctx.beginPath();
  ctx.arc(x, y, 27, 0, 2 * Math.PI);
  ctx.fillStyle = LIVE;
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
}
