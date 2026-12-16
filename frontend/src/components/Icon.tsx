import type { SVGProps } from 'react';
import { Frost, useSvgId } from './Frost';

/**
 * Frosted-glass icon set (24x24, no icon font). `d` is the glass, filled when `solid` and stroked as a tube;
 * `mark` is detail drawn on the glass; `light` is the coloured disc behind it (cx, cy, r), null for none, in the
 * colour of `tone` (sky by default). Glass edge and marks take currentColor, so states still colour the icon.
 */
type Tone = 'sky' | 'sun' | 'rain' | 'storm' | 'heat' | 'night' | 'warn' | 'ice' | 'leaf' | 'pink' | 'haze';
type Spec = { d: string; solid?: boolean; mark?: string; light?: readonly [number, number, number] | null; tone?: Tone };

const specs = {
  map: { d: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z', solid: true, mark: 'M9 4v14m6-12v14', light: [13, 12, 5] },
  list: { d: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01', light: [6, 12, 4.5] },
  alert: { tone: 'warn', d: 'M12 3 2 20h20L12 3Z', solid: true, mark: 'M12 9.5v4m0 3.2h.01', light: [12, 14.5, 4.8] },
  book: { d: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z', solid: true, mark: 'M8.5 7.5h6M8.5 10.5h4', light: [12, 10, 5] },
  palette: { tone: 'pink',
    d: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1.3-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.1-4-7.5-9-7.5Z',
    solid: true,
    mark: 'M7.5 11h.01M10 7h.01M15 7.5h.01',
    light: [14, 9, 4.5],
  },
  sun: { tone: 'sun',
    d: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    solid: true,
    light: [12, 12, 4.5],
  },
  moon: { tone: 'night', d: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z', solid: true, light: [13, 13, 5] },
  play: { d: 'M7 4.5v15l12-7.5-12-7.5Z', solid: true, light: [11, 12, 4.5] },
  pause: { d: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z', solid: true, light: [12, 12, 5] },
  close: { d: 'M6 6l12 12M18 6 6 18', light: null },
  split: { d: 'M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4', light: [12, 12, 4.5] },
  locate: { d: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z', mark: 'M12 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z', light: [12, 12, 4] },
  thermo: { tone: 'heat', d: 'M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z', solid: true, light: [12, 17, 3.6] },
  drop: { tone: 'rain', d: 'M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11Z', solid: true, light: [12, 15, 4.5] },
  bolt: { tone: 'storm', d: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', solid: true, light: [12, 11, 4.5] },
  wind: { d: 'M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7', light: [13, 7, 4] },
  heat: { tone: 'heat', d: 'M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 1-3s1 2 2 2c0-3-1-5 1-8Z', solid: true, mark: 'M6 20h12', light: [12, 13, 4.5] },
  cloud: { tone: 'sun', d: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18Z', solid: true, light: [14, 10, 5] },
  cold: { tone: 'ice', d: 'M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11M9 4l3 2 3-2M9 20l3-2 3 2', light: [12, 12, 4.5] },
  info: { d: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', solid: true, mark: 'M12 11v6m0-9h.01', light: [13, 10, 5] },
  layers: { d: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5', solid: true, light: [12, 8, 4.5] },
  search: { d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5', solid: true, light: [12, 10, 4.5] },
  chevron: { d: 'm9 6 6 6-6 6', light: null },
  mountain: { tone: 'leaf', d: 'm3 20 6-10 4 6 3-4 5 8H3Z', solid: true, light: [11, 15, 4.5] },
  grid: { d: 'M4 4h16v16H4z', solid: true, mark: 'M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16', light: [13, 10, 5] },
  radar: { tone: 'rain', d: 'M12 21a9 9 0 1 1 9-9M12 17a5 5 0 1 1 5-5M12 12 18 6M12 12h.01', light: [14, 10, 4.5] },
  cyclone: { tone: 'rain',
    d: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-8a6 6 0 0 1 6 6M12 18a6 6 0 0 1-6-6M12 2a10 10 0 0 1 10 10M12 22A10 10 0 0 1 2 12',
    light: [12, 12, 4.5],
  },
  refresh: { d: 'M20 11a8 8 0 0 0-14.5-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.5 4.3l1.5-1.8M20 20v-4.5h-4.5', light: [12, 12, 4.5] },
  compass: { tone: 'sun', d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', solid: true, mark: 'M15.5 8.5l-2 5-5 2 2-5 5-2Z', light: [13, 10, 5] },
  air: { tone: 'haze', d: 'M3 8h10a3 3 0 1 0-3-3M3 12h15M3 16h9a3 3 0 1 1-3 3M17 8h4M14 16h7', light: [12, 8, 4] },
  cloudOff: { d: 'M7 18h10a4 4 0 0 0 1.9-7.5M9.5 5.6A6 6 0 0 1 17.7 9.4M4.3 14.5A4.3 4.3 0 0 0 7 18', mark: 'M3 3l18 18', light: [13, 11, 4.5] },
} satisfies Record<string, Spec>;

export type IconName = keyof typeof specs;

/** Width of a glass stroke: a little heavier than the old 1.75 line so the frost reads at 16-24 px. */
const GLASS = 2.3;

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const id = useSvgId();
  const s: Spec = specs[name];
  const light = s.light ? <circle className={`glass-light glass-light--${s.tone ?? 'sky'}`} cx={s.light[0]} cy={s.light[1]} r={s.light[2]} /> : undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      overflow="visible"
      {...props}
    >
      <Frost id={id} back={light} glass={s.d} solid={s.solid} width={GLASS} edgeClass="glass-edge" />
      {s.mark && <path d={s.mark} className="glass-mark" stroke="currentColor" strokeWidth={1.6} />}
    </svg>
  );
}

export const hazardIcon: Record<string, IconName> = {
  heat: 'heat',
  hot: 'thermo',
  rain: 'drop',
  storm: 'bolt',
  wind: 'wind',
  cold: 'cold',
};
