import type { SVGProps } from 'react';

/**
 * The site's own icons (24x24): a fine 1.5 line with one solid part, the piece each picture is about (the needle's
 * north, the bulb, the lit cell). `d` is the line, `solid` the filled part.
 */
const icons: Record<string, { d?: string; solid?: string }> = {
  map: { d: 'M8 13.4 3 16l9 4.6 9-4.6-5-2.6M12 16.6c-3-3.3-4.6-5.8-4.6-8.3a4.6 4.6 0 1 1 9.2 0c0 2.5-1.6 5-4.6 8.3Z', solid: dot(12, 8.2, 1.6) },
  list: { d: 'M9.5 6h11M9.5 12h11M9.5 18h7', solid: dot(4.6, 6, 1.5) + dot(4.6, 12, 1.5) + dot(4.6, 18, 1.5) },
  alert: { d: 'M10.2 4.5 2.8 17.4a2 2 0 0 0 1.8 3h14.8a2 2 0 0 0 1.8-3L13.8 4.5a2.1 2.1 0 0 0-3.6 0ZM12 9.4v4.2', solid: dot(12, 16.9, 1.1) },
  book: { d: 'M12 6.3C9.9 4.9 7.2 4.4 3.5 4.8v13.2c3.7-.4 6.4.1 8.5 1.5 2.1-1.4 4.8-1.9 8.5-1.5V4.8C16.8 4.4 14.1 4.9 12 6.3Zm0 0v13.2' },
  palette: { d: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1.3-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5h2a5 5 0 0 0 5-5C21 6.4 17 3 12 3Z', solid: dot(7.6, 11.5, 1.2) + dot(10.2, 7.3, 1.2) + dot(15, 7.5, 1.2) },
  sun: { d: 'M12 2.5v2m0 15v2M21.5 12h-2m-15 0h-2m16.2-6.7-1.4 1.4M6.7 17.3l-1.4 1.4m13.4 0-1.4-1.4M6.7 6.7 5.3 5.3', solid: dot(12, 12, 4) },
  moon: { d: 'M20.2 14.3A8.4 8.4 0 1 1 9.7 3.8a6.7 6.7 0 0 0 10.5 10.5Z' },
  play: { solid: 'M8 5.7v12.6a1 1 0 0 0 1.5.85l10-6.3a1 1 0 0 0 0-1.7l-10-6.3A1 1 0 0 0 8 5.7Z' },
  pause: { solid: 'M7.8 5h1.4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7.8a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm7 0h1.4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-1.4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z' },
  close: { d: 'm6.5 6.5 11 11m0-11-11 11' },
  split: { d: 'M12 3.5v17M7.5 8.5 4 12l3.5 3.5m9-7L20 12l-3.5 3.5' },
  locate: { d: 'M12 2.5V6m0 12v3.5M2.5 12H6m12 0h3.5M12 18.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Z', solid: dot(12, 12, 2.3) },
  thermo: { d: 'M14.5 13.7V5.5a2.5 2.5 0 0 0-5 0v8.2a4.5 4.5 0 1 0 5 0ZM12 9.5v6', solid: dot(12, 17.3, 2.1) },
  drop: { d: 'M12 3.2c3.6 4 6.2 7.3 6.2 10.8a6.2 6.2 0 0 1-12.4 0C5.8 10.5 8.4 7.2 12 3.2Zm-2.9 11.1a3 3 0 0 0 2.7 2.9' },
  bolt: { d: 'M13.3 2.8 4.7 13.5h6.2l-1.2 7.7 8.9-11.3h-6.4l1.1-7.1Z' },
  wind: { d: 'M3 8.5h11.2A2.8 2.8 0 1 0 11.4 5.7M3 12.5h15.2a2.9 2.9 0 1 1-2.9 2.9M3 16.5h7.5' },
  heat: { d: 'M12.3 2.8c.4 3.1 5 5.2 5 9.7a5.3 5.3 0 0 1-10.6 0c0-2.3 1.2-3.5 1.9-4.8.5 1.4 1.2 2 2.1 2.2-.4-2.6.2-5.1 1.6-7.1ZM5.5 21h13' },
  cloud: { d: 'M7.2 18.5h9.9a4.2 4.2 0 0 0 .5-8.4 6.2 6.2 0 0 0-11.9-.4 4.5 4.5 0 0 0 1.5 8.8Z' },
  cold: { d: 'M12 2.8v18.4M4 7.4l16 9.2M20 7.4 4 16.6M9.5 4.3 12 6.2l2.5-1.9m-5 15.4 2.5-1.9 2.5 1.9' },
  info: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-9.8v5.3', solid: dot(12, 8, 1.1) },
  layers: { d: 'm3.5 12.3 8.5 4.5 8.5-4.5M3.5 16.2l8.5 4.5 8.5-4.5', solid: 'M12.5 3.6a1 1 0 0 0-1 0L3.7 7.7a.8.8 0 0 0 0 1.4l7.8 4.1a1 1 0 0 0 1 0l7.8-4.1a.8.8 0 0 0 0-1.4l-7.8-4.1Z' },
  search: { d: 'M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6Zm5-1.8 4.7 4.7' },
  chevron: { d: 'm9.5 6.5 5.5 5.5-5.5 5.5' },
  mountain: { d: 'm2.8 19.5 6.7-12 4 7 2.3-3.7 5.4 8.7H2.8Z', solid: 'M9.5 7.5 7.1 11.8l1.5 1 1.1-1 1.3 1.2 1-.9-2.5-4.6Z' },
  grid: { d: 'M5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4ZM4 9.3h16M4 14.7h16M9.3 4v16m5.4-16v16', solid: 'M9.3 9.3h5.4v5.4H9.3z' },
  radar: { d: 'M12 20.8A8.8 8.8 0 1 1 20.8 12M12 16.6a4.6 4.6 0 1 1 4.6-4.6M12 12l6.2-6.2', solid: dot(12, 12, 1.7) + dot(18.6, 17.3, 1.3) },
  cyclone: { d: 'M12 6.2a5.8 5.8 0 0 1 5.8 5.8M12 17.8A5.8 5.8 0 0 1 6.2 12M12 2.5a9.5 9.5 0 0 1 9.5 9.5M12 21.5A9.5 9.5 0 0 1 2.5 12', solid: dot(12, 12, 2.2) },
  refresh: { d: 'M20 11a8 8 0 0 0-14.5-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.5 4.3l1.5-1.8m0 4.5v-4.5h-4.5' },
  compass: { d: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-1.9-7.1L8.2 15.8l1.9-5.7', solid: 'M15.8 8.2 13.9 13.9l-3.8-3.8 5.7-1.9Z' },
  air: { d: 'M3 7.5h9.7A2.5 2.5 0 1 0 10.2 5M3 11.8h12.5', solid: dot(19, 9, 1.3) + dot(20, 13.8, 1.3) + dot(15.5, 15.8, 1.3) + dot(5.5, 16.5, 1.3) + dot(10.3, 16, 1.3) + dot(13, 20, 1.3) + dot(7.9, 20.3, 1.3) + dot(18.3, 19, 1.3) },
  share: { d: 'M12 14.5V3.8m0 0L8.2 7.4M12 3.8l3.8 3.6M7.5 11H6.8A1.8 1.8 0 0 0 5 12.8v5.4A1.8 1.8 0 0 0 6.8 20h10.4a1.8 1.8 0 0 0 1.8-1.8v-5.4a1.8 1.8 0 0 0-1.8-1.8h-.7' },
  download: { d: 'M12 4v10.7m0 0 3.8-3.6M12 14.7l-3.8-3.6M4.5 16.5v1.7A1.8 1.8 0 0 0 6.3 20h11.4a1.8 1.8 0 0 0 1.8-1.8v-1.7' },
  link: { d: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1.2 1.2M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2' },
  check: { d: 'm5 12.8 4.4 4.4L19 7.4' },
  cloudOff: { d: 'M3.5 3.5l17 17M7.2 18.5h9.9c.9 0 1.7-.3 2.4-.7M9.3 6.2a6.2 6.2 0 0 1 8.3 3.9 4.2 4.2 0 0 1 3.5 4.4M6.1 9.3a4.5 4.5 0 0 0 1.1 9.2' },
};

/** A filled circle as path data. */
function dot(x: number, y: number, r: number) {
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
}

export type IconName = keyof typeof icons;

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const { d, solid } = icons[name];
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      {solid && <path d={solid} fill="currentColor" stroke="none" />}
      {d && <path d={d} />}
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
