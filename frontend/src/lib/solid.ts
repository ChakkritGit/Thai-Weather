/**
 * Charts with thickness: the front edge stands exactly on the axes, only the depth is drawn askew, up and to the right,
 * lit from the left. Styles in design/deck.css (`.solid`).
 */
export type Point = readonly [x: number, y: number];
export type Depth = readonly [dx: number, dy: number];
export interface Face {
  /** `s2` faces the light, `s-2` turns away from it, `under` is so steep that its lower side shows */
  shade: string;
  d: string;
}

/** The line `pts` (left to right) pushed back by `depth`. Neighbours that lean the same way share a path. */
export function ribbon(pts: readonly Point[], [dx, dy]: Depth): Face[] {
  const out: Face[] = [];
  const lean = dy / dx;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    if (![ax, ay, bx, by].every(Number.isFinite)) continue;
    const rise = (ay - by) / Math.max(0.1, bx - ax);
    const shade = rise > lean ? 'under' : `s${Math.round(Math.max(-1, rise / lean) * 2)}`;
    if (out[out.length - 1]?.shade !== shade) out.push({ shade, d: '' });
    out[out.length - 1].d += `M${ax.toFixed(1)},${ay.toFixed(1)}L${bx.toFixed(1)},${by.toFixed(1)}l${dx},${-dy}L${(ax + dx).toFixed(1)},${(ay - dy).toFixed(1)}Z`;
  }
  return out;
}

/** A box from `y0` (its foot) up to `y1`, `w` wide from `x`. */
export function box(x: number, w: number, y0: number, y1: number, [dx, dy]: Depth): Face[] {
  return [
    { shade: 'side', d: `M${x + w},${y0}V${y1}l${dx},${-dy}V${y0 - dy}Z` },
    { shade: 's0', d: `M${x},${y1}H${x + w}l${dx},${-dy}H${x + dx}Z` },
    { shade: 'front', d: `M${x},${y0}V${y1}H${x + w}V${y0}Z` },
  ];
}
