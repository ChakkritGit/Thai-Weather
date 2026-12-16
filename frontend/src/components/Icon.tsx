import type { SVGProps } from 'react';
import { useSvgId } from '@/lib/svgId';

/**
 * Stroke icon set (24x24, 1.75 stroke, no icon font). Icons with a closed body (`fill`) are thin frosted glass
 * inside the line: a faint wash of currentColor under a white frost that fades downwards (.icon-fill, .icon-frost).
 */
const icons: Record<string, { d: string; fill?: string }> = {
  map: { d: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14', fill: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z' },
  list: { d: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01' },
  alert: { d: 'M12 3 2 20h20L12 3Zm0 6v5m0 3h.01', fill: 'M12 3 2 20h20L12 3Z' },
  book: { d: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Zm0 14a2 2 0 0 1 2-2h13', fill: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z' },
  palette: {
    d: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1.3-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.1-4-7.5-9-7.5ZM7.5 11h.01M10 7h.01M15 7.5h.01',
    fill: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1.3-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.1-4-7.5-9-7.5Z',
  },
  sun: {
    d: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    fill: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  },
  moon: { d: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z', fill: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z' },
  play: { d: 'M7 4.5v15l12-7.5-12-7.5Z', fill: 'M7 4.5v15l12-7.5-12-7.5Z' },
  pause: { d: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z', fill: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z' },
  close: { d: 'M6 6l12 12M18 6 6 18' },
  split: { d: 'M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4' },
  locate: {
    d: 'M12 2v3m0 14v3M2 12h3m14 0h3M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm0-3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    fill: 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z',
  },
  thermo: { d: 'M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z', fill: 'M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0Z' },
  drop: { d: 'M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11Z', fill: 'M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11Z' },
  bolt: { d: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', fill: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z' },
  wind: { d: 'M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7' },
  heat: { d: 'M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 1-3s1 2 2 2c0-3-1-5 1-8Zm-6 18h12', fill: 'M12 2c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 1-3s1 2 2 2c0-3-1-5 1-8Z' },
  cloud: { d: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18Z', fill: 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18Z' },
  cold: { d: 'M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11M9 4l3 2 3-2M9 20l3-2 3 2' },
  info: { d: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-11v6m0-9h.01', fill: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z' },
  layers: { d: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5', fill: 'm12 3 9 5-9 5-9-5 9-5Z' },
  search: { d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5', fill: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z' },
  chevron: { d: 'm9 6 6 6-6 6' },
  mountain: { d: 'm3 20 6-10 4 6 3-4 5 8H3Z', fill: 'm3 20 6-10 4 6 3-4 5 8H3Z' },
  grid: { d: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16', fill: 'M4 4h16v16H4z' },
  radar: { d: 'M12 21a9 9 0 1 1 9-9M12 17a5 5 0 1 1 5-5M12 12 18 6M12 12h.01' },
  cyclone: {
    d: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0-8a6 6 0 0 1 6 6M12 18a6 6 0 0 1-6-6M12 2a10 10 0 0 1 10 10M12 22A10 10 0 0 1 2 12',
  },
  refresh: { d: 'M20 11a8 8 0 0 0-14.5-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.5 4.3l1.5-1.8M20 20v-4.5h-4.5' },
  compass: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.5-12.5-2 5-5 2 2-5 5-2Z', fill: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z' },
  air: { d: 'M3 8h10a3 3 0 1 0-3-3M3 12h15M3 16h9a3 3 0 1 1-3 3M17 8h4M14 16h7' },
  cloudOff: { d: 'M3 3l18 18M7 18h10a4 4 0 0 0 1.9-7.5M9.5 5.6A6 6 0 0 1 17.7 9.4M4.3 14.5A4.3 4.3 0 0 0 7 18' },
};

export type IconName = keyof typeof icons;

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const id = useSvgId();
  const { d, fill } = icons[name];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {fill && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0.3" y2="1">
              <stop offset="0" className="icon-frost" stopColor="#fff" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={fill} className="icon-fill" fill="currentColor" stroke="none" />
          <path d={fill} fill={`url(#${id})`} stroke="none" />
        </>
      )}
      <path d={d} fill="none" />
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
