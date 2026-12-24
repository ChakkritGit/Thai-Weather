/** The shapes of a chart as path data (styles: design/base.css and, for `.solid`, design/deck.css). */
export type Point = readonly [x: number, y: number];
export interface Face {
  shade: 'side' | 'top' | 'front';
  d: string;
}

/**
 * The smooth line through `pts` (left to right), or with `floor` the area between it and there. Between two points it
 * never leaves their two values, so it shows no peak that was not forecast (monotone cubic). A missing value is a gap.
 */
export function curve(pts: readonly Point[], floor?: number): string {
  const runs: Point[][] = [[]];
  for (const p of pts) {
    if (p.every(Number.isFinite)) runs[runs.length - 1].push(p);
    else runs.push([]);
  }
  const f = (v: number) => v.toFixed(1);
  return runs
    .filter((run) => run.length > 1)
    .map((run) => {
      const rise = run.slice(1).map(([x, y], i) => (y - run[i][1]) / (x - run[i][0]));
      const lean = run.map((_, i) => {
        const [a, b] = [rise[i - 1] ?? rise[i], rise[i] ?? rise[i - 1]];
        return a * b <= 0 ? 0 : Math.sign(a) * Math.min(2 * Math.abs(a), 2 * Math.abs(b), Math.abs(a + b) / 2);
      });
      const line = run.reduce((d, [x, y], i) => {
        if (!i) return `M${f(x)},${f(y)}`;
        const [px, py] = run[i - 1];
        const third = (x - px) / 3;
        return `${d}C${f(px + third)},${f(py + third * lean[i - 1])} ${f(x - third)},${f(y - third * lean[i])} ${f(x)},${f(y)}`;
      }, '');
      return floor === undefined ? line : `${line}V${f(floor)}H${f(run[0][0])}Z`;
    })
    .join('');
}

/**
 * A box `w` wide from `x`, from `y0` (its foot) up to `y1`: its front stands exactly on the axes, only its depth is drawn
 * askew, up and to the right. No deeper than half its height, or a chance of 2 % would look like 5.
 */
export function box(x: number, w: number, y0: number, y1: number): Face[] {
  const dx = Math.min(w * 0.45, (y0 - y1) * 0.5);
  const dy = dx * 0.76;
  return [
    { shade: 'side', d: `M${x + w},${y0}V${y1}l${dx},${-dy}V${y0 - dy}Z` },
    { shade: 'top', d: `M${x},${y1}H${x + w}l${dx},${-dy}H${x + dx}Z` },
    { shade: 'front', d: `M${x},${y0}V${y1}H${x + w}V${y0}Z` },
  ];
}
