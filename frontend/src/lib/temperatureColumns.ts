import { scaleColor, scales } from './color';

const shade = ([r, g, b]: number[], k: number) => `rgb(${[r, g, b].map((v) => Math.round(Math.min(255, v * k))).join(',')})`;

/** The coming hours' temperature as a row of solid columns (an SVG data URI, for satori and canvas): height and colour are the value, the first one is the card's hour. */
export function temperatureColumns(values: number[], height: number, pitch = 21): { src: string; width: number; height: number } {
  const [w, dx, dy] = [pitch * 0.62, pitch * 0.3, pitch * 0.2];
  const lo = Math.min(...values);
  // six degrees at least, so that a still night does not look like a mountain range
  const span = Math.max(6, Math.max(...values) - lo);
  const floor = 14;
  const width = Math.ceil(values.length * pitch + dx);
  const body = values
    .map((v, i) => {
      const c = scaleColor(scales.temperature, v);
      const x = i * pitch;
      const top = height - floor - ((v - lo) / span) * (height - floor - dy);
      const n = (k: number) => k.toFixed(1);
      return (
        `<path fill="${shade(c, 0.52)}" d="M${n(x + w)} ${n(top)}l${n(dx)} ${n(-dy)}V${n(height - dy)}L${n(x + w)} ${height}Z"/>` +
        `<path fill="${shade(c, 0.84)}" d="M${n(x)} ${n(top)}h${n(w)}V${height}H${n(x)}Z"/>` +
        `<path fill="${shade(c, 1.12)}" d="M${n(x)} ${n(top)}l${n(dx)} ${n(-dy)}h${n(w)}l${n(-dx)} ${n(dy)}Z"/>`
      );
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return { src: `data:image/svg+xml;base64,${btoa(svg)}`, width, height };
}
