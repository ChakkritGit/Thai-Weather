import { useId, type ReactNode } from 'react';

/** Per-instance SVG ids: useId's «» and colons are not safe inside url(#…). */
export function useSvgId(): string {
  return 'f' + useId().replace(/[^\w-]/g, '');
}

const BOX = { maskUnits: 'userSpaceOnUse', x: -4, y: -4, width: 32, height: 32 } as const;

/**
 * Frosted glass in a 24x24 icon: `back` (a coloured shape behind) is sharp where the glass is not and
 * blurred where it is, under a white frost with a fine grain. `glass` is the pane's outline: a path filled
 * when `solid`, and stroked `width` wide (open strokes become glass tubes).
 */
export function Frost({
  id,
  back,
  glass,
  solid = true,
  width = 0,
  edgeClass,
}: {
  id: string;
  back?: ReactNode;
  glass: string;
  solid?: boolean;
  width?: number;
  edgeClass: string;
}) {
  const fill = (c: string) => (solid ? c : 'none');
  return (
    <>
      <defs>
        <mask id={`${id}i`} {...BOX}>
          <path d={glass} fill={fill('#fff')} stroke={width ? '#fff' : 'none'} strokeWidth={width} />
        </mask>
        <mask id={`${id}o`} {...BOX}>
          <rect x={-4} y={-4} width={32} height={32} fill="#fff" />
          <path d={glass} fill={fill('#000')} stroke="#000" strokeWidth={width + 1.2} />
        </mask>
        <filter id={`${id}b`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id={`${id}n`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.9 -0.35" />
        </filter>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" className="frost-a" stopColor="#fff" />
          <stop offset="1" className="frost-b" stopColor="#fff" />
        </linearGradient>
      </defs>
      {back && <g mask={`url(#${id}o)`}>{back}</g>}
      <path d={glass} className={edgeClass} fill={fill('currentColor')} strokeWidth={width + 1.2} />
      <g mask={`url(#${id}i)`}>
        {back && <g filter={`url(#${id}b)`}>{back}</g>}
        <rect x={-4} y={-4} width={32} height={32} fill={`url(#${id}g)`} />
        <rect x={-4} y={-4} width={32} height={32} filter={`url(#${id}n)`} className="frost-grain" />
      </g>
    </>
  );
}
