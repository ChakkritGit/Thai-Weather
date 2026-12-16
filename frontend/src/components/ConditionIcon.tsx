import type { ReactNode } from 'react';
import type { ConditionCode } from '../lib/api';
import { Frost, useSvgId } from './Frost';

/**
 * A weather condition as a small picture (24x24) in frosted glass: a frosted cloud (or disc) in front of the
 * sun or moon and a coloured copy of itself (warm, rain blue, storm violet), seen blurred through the frost.
 * Colours come from CSS (.cond-*).
 */

function rays(cx: number, cy: number, a: number, b: number): string {
  return Array.from({ length: 8 }, (_, i) => {
    const t = (i * Math.PI) / 4;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    return `M${(cx + a * c).toFixed(2)} ${(cy + a * s).toFixed(2)}L${(cx + b * c).toFixed(2)} ${(cy + b * s).toFixed(2)}`;
  }).join('');
}

const disc = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const sun = (cx: number, cy: number, r: number) => (
  <g className="cond-sun">
    <circle cx={cx} cy={cy} r={r} />
    <path d={rays(cx, cy, r + 1.7, r + 3.1)} />
  </g>
);
const MOON_D = 'M13.5 9.6A5 5 0 0 1 7.9 4a5 5 0 1 0 5.6 5.6Z';
const MOON_BIG_D = 'M19 14.2A7.4 7.4 0 0 1 9.8 5a7.4 7.4 0 1 0 9.2 9.2Z';
const moon = (d: string) => <path className="cond-moon" d={d} />;

const CLOUD = 'M8 19h9.5a3.8 3.8 0 0 0 .4-7.6A5.6 5.6 0 0 0 7.2 11 4 4 0 0 0 8 19Z';
const CLOUD_HIGH = 'M8 15h9.5a3.6 3.6 0 0 0 .4-7.2A5.3 5.3 0 0 0 7.4 7.4 3.8 3.8 0 0 0 8 15Z';
const CLOUD_SMALL = 'M11 20h7a3 3 0 0 0 .3-6 4.3 4.3 0 0 0-8.3.9A2.6 2.6 0 0 0 11 20Z';
const CLOUD_BACK = <path className="cond-cloud-back" d="M13.2 12h6.3a3 3 0 0 0 .3-6 4.4 4.4 0 0 0-8.4.3 3.1 3.1 0 0 0 1.8 5.7Z" />;
const FOG = 'M4 7.8h16a1.2 1.2 0 0 1 0 2.4H4a1.2 1.2 0 0 1 0-2.4ZM6 11.8h12a1.2 1.2 0 0 1 0 2.4H6a1.2 1.2 0 0 1 0-2.4ZM4 15.8h16a1.2 1.2 0 0 1 0 2.4H4a1.2 1.2 0 0 1 0-2.4Z';
const STORM_BOLT = <path className="cond-bolt" d="M12.4 13.5 10.2 17.5h2.6l-1.4 4.5 4.4-6h-2.6l1.3-2.5Z" />;
const drops = (xs: number[], heavy = false) => (
  <g className={heavy ? 'cond-rain cond-rain--heavy' : 'cond-rain'}>
    {xs.map((x) => <path key={x} d={heavy ? `M${x} 17l-1.4 4` : `M${x} 17.5l-1 3`} />)}
  </g>
);

type Tint = 'sun' | 'night' | 'rain' | 'storm' | 'grey';
type Look = { back?: ReactNode; glass: string; front?: ReactNode; tint: Tint };

function look(code: ConditionCode, night: boolean): Look {
  const small = night ? moon(MOON_D) : sun(9, 9, 3.6);
  const warm: Tint = night ? 'night' : 'sun';
  switch (code) {
    case 'clear':
      return night ? { glass: MOON_BIG_D, tint: 'night' } : { back: sun(13.2, 13.2, 4.4), glass: disc(11, 11, 4.6), tint: 'sun' };
    case 'mostly_clear': return { back: small, glass: CLOUD_SMALL, tint: warm };
    case 'partly_cloudy': return { back: small, glass: CLOUD, tint: warm };
    case 'mostly_cloudy': return { back: <>{small}{CLOUD_BACK}</>, glass: CLOUD, tint: 'grey' };
    case 'cloudy': return { back: CLOUD_BACK, glass: CLOUD, tint: 'grey' };
    case 'fog': return { glass: FOG, tint: 'grey' };
    case 'drizzle': return { glass: CLOUD_HIGH, front: drops([9, 12.5]), tint: 'rain' };
    case 'rain': return { glass: CLOUD_HIGH, front: drops([9, 12.5, 16]), tint: 'rain' };
    case 'heavy_rain': return { glass: CLOUD_HIGH, front: drops([8, 11.5, 15, 18.5], true), tint: 'rain' };
    case 'thunderstorm': return { glass: CLOUD_HIGH, front: <>{STORM_BOLT}{drops([8.5, 17.5])}</>, tint: 'storm' };
  }
}

export function ConditionIcon({ code, night = false, size = 24, title }: { code: ConditionCode; night?: boolean; size?: number; title?: string }) {
  const id = useSvgId();
  const { back, glass, front, tint } = look(code, night);
  const shadow = <path d={glass} transform="translate(2 2)" className={`cond-back cond-back--${tint}`} />;
  return (
    <svg className="cond-icon" viewBox="0 0 24 24" width={size} height={size} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <Frost id={id} back={<>{back}{shadow}</>} glass={glass} edgeClass="cond-glass" />
      {front}
    </svg>
  );
}
