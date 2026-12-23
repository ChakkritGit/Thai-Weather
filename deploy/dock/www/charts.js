// Small SVG time-series charts for Dock (no dependencies).
// Solid shapes with one light from the left, as the containers' stage: an area is a cut block, a line a ribbon, a
// column a box. Only depth is drawn askew, up and to the right: every front edge stands exactly on the axes.
// Hairline grid, one y-axis. Crosshair + tooltip listing every series (pointer and keyboard),
// legend for >= 2 series, a table view for every chart. All text is set with textContent.
import { LOCALE, tx } from './i18n.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ns = SVG) => {
  const e = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  return e;
};
const div = (cls, text) => {
  const d = document.createElement('div');
  if (cls) d.className = cls;
  if (text !== undefined) d.textContent = text;
  return d;
};

const colours = new Map();
/** "var(--s1)" → the current theme's colour (SVG attributes cannot hold CSS variables) */
const resolve = (c) => {
  if (!c.startsWith('var(')) return c;
  if (!colours.has(c)) colours.set(c, getComputedStyle(document.documentElement).getPropertyValue(c.slice(4, -1)).trim() || c);
  return colours.get(c);
};
const live = new Set(); // the charts of the page, drawn again when the OS switches light / dark
const recolour = () => { colours.clear(); live.forEach((change) => change()); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolour);
// … or when the theme is picked in Dock (i18n.js setTheme)
window.addEventListener('dock-theme', recolour);

// Charts take turns: only those on or near the screen are drawn, and no more a frame than fits in SLICE. The overview
// has 75, two of them on the screen: drawing them all at once held every visit to it still for 0.2 to 1.7 s.
const SLICE = 6; // ms
const waiting = new Set();
let turn = 0;
function drawWaiting() {
  turn = 0;
  const end = performance.now() + SLICE;
  for (const draw of waiting) {
    waiting.delete(draw);
    draw();
    if (performance.now() >= end) break;
  }
  if (waiting.size) turn = requestAnimationFrame(drawWaiting);
}
const told = new WeakMap(); // a plot → what hears that it came near the screen, or left it
const near = new IntersectionObserver((entries) => { for (const e of entries) told.get(e.target)?.(e.isIntersecting); }, { rootMargin: '600px 0px' });

/** 0, 25, 50 … – clean tick steps (1 / 2 / 2.5 / 5 × 10^k) */
export function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}

const timeFmt = (rangeS, daily = false) => {
  const opts = daily || rangeS > 2 * 86400
    ? { weekday: 'short', day: 'numeric' }
    : { hour: '2-digit', minute: '2-digit', hour12: false };
  const f = new Intl.DateTimeFormat(LOCALE, { ...opts, timeZone: 'Asia/Bangkok' });
  return (t) => f.format(new Date(t * 1000));
};
const fullTime = new Intl.DateTimeFormat(LOCALE, { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

/** Wall-clock ticks shared by every chart with the same time range and width. */
function timeTicks(start, end, width) {
  const count = Math.max(1, Math.min(6, Math.floor(width / 80)));
  const raw = (end - start) / count;
  const interval = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 259200, 604800]
    .reduce((best, s) => Math.abs(s - raw) < Math.abs(best - raw) ? s : best, Math.ceil(raw / 86400) * 86400);
  const offset = 7 * 3600; // Align days to midnight in Bangkok, including on devices in other zones.
  const out = [];
  for (let t = Math.ceil((start + offset) / interval) * interval - offset; t < end; t += interval) {
    const px = ((t - start) / (end - start)) * width;
    if (px >= 24 && px <= width - 24) out.push(t);
  }
  return out.length ? out : [(start + end) / 2];
}

/**
 * The top of a cut block, or a whole ribbon: the edge `pts` ([x, y] left to right) pushed back by `depth`. Parts that
 * lean the same way share a path and a shade, `s-2` (falls away from the light) to `s2` (faces it); `under` is a ribbon
 * so steep that its lower side shows. Left to right, since what is further right stands nearer.
 */
function ribbon(pts, [dx, dy]) {
  const out = [];
  const lean = dy / dx;
  let last = null;
  for (let i = 1; i < pts.length; i++) {
    const [[ax, ay], [bx, by]] = [pts[i - 1], pts[i]];
    const rise = (ay - by) / Math.max(0.1, bx - ax);
    const shade = rise > lean ? 'under' : `s${Math.round(Math.max(-1, Math.min(1, rise / lean)) * 2)}`;
    if (last?.shade !== shade) out.push((last = { shade, d: '' }));
    last.d += `M${ax.toFixed(1)},${ay.toFixed(1)}L${bx.toFixed(1)},${by.toFixed(1)}l${dx},${-dy}L${(ax + dx).toFixed(1)},${(ay - dy).toFixed(1)}Z`;
  }
  return out.map(({ shade, d }) => el('path', { d, class: shade }));
}

/** Sum consecutive points so a columns chart never has more than `max` bars (counters only). */
function bin(times, series, max, step) {
  const n = times.length;
  const k = Math.max(1, Math.ceil(n / max));
  if (k === 1) return { times, series, ends: times.map((t) => t + step) };
  const t2 = [];
  const ends = [];
  for (let i = 0; i < n; i += k) {
    t2.push(times[i]);
    ends.push(times[Math.min(n, i + k) - 1] + step);
  }
  const s2 = series.map((s) => {
    const v = [];
    for (let i = 0; i < n; i += k) {
      let sum = null;
      for (let j = i; j < Math.min(n, i + k); j++) if (s.values[j] !== null && s.values[j] !== undefined) sum = (sum ?? 0) + s.values[j];
      v.push(sum);
    }
    return { ...s, values: v };
  });
  return { times: t2, series: s2, ends };
}

/**
 * The samples worth drawing where there are more than `most`: of each stretch the lowest and the highest, so no peak
 * is lost, and both ends. A stretch without any sample keeps one, as the gap it is.
 */
function pick(n, most, value) {
  const k = Math.ceil((2 * n) / most);
  if (k <= 2) return Array.from({ length: n }, (_, i) => i);
  const out = new Set([0]);
  for (let i = 0; i < n; i += k) {
    let [lo, hi] = [-1, -1];
    for (let j = i; j < Math.min(n, i + k); j++) {
      const v = value(j);
      if (v === null) continue;
      if (lo < 0 || v < value(lo)) lo = j;
      if (hi < 0 || v > value(hi)) hi = j;
    }
    if (lo < 0) out.add(i);
    else out.add(Math.min(lo, hi)).add(Math.max(lo, hi));
  }
  return [...out.add(n - 1)];
}

/**
 * chart(host, opts) → { update(opts), destroy() }
 * opts: { times: unix s[], series: [{ name, color, values: (number|null)[] }], kind: 'line'|'area'|'stack'|'columns',
 *         format: v => string, max?: number, ref?: { value, label }, height?: number, compact?: boolean, label: string,
 *         step?: seconds per bucket (time domain and tooltip) }
 */
export function chart(host, initial) {
  const wrap = div('chart');
  const plot = div('chart-plot');
  const tip = div('chart-tip');
  tip.hidden = true;
  const legend = div('chart-legend');
  const details = document.createElement('details');
  details.className = 'chart-table';
  const summary = document.createElement('summary');
  summary.textContent = tx('ดูเป็นตาราง');
  details.append(summary);
  plot.append(tip);
  wrap.append(plot);
  host.append(wrap);
  let opts = initial;
  let svg = null;
  let geo = null;
  let index = -1;
  let width = 0;
  let close = false; // on the screen or near it
  let stale = true; // its figures, width or colours are not those it was drawn with
  const tall = () => opts.height ?? (opts.compact ? 72 : 180);

  /** what stands round the plot, at once: a card has its full height before its chart's turn comes */
  function frame() {
    const { compact, series, kind, format } = opts;
    plot.style.minHeight = `${tall()}px`;
    if (compact) return;
    legend.replaceChildren();
    if (series.length > 1) {
      for (const ser of series) {
        const item = div('legend-item');
        const key = document.createElement('span');
        key.className = kind === 'line' ? 'key key-line' : 'key key-box';
        key.style.background = resolve(ser.color);
        // counters (requests, bytes per bucket) show the range total, gauges the latest value
        const latest = opts.legend === 'sum'
          ? ser.values.reduce((a, b) => a + (b ?? 0), 0)
          : ser.values.findLast((v) => v !== null && v !== undefined);
        const name = document.createElement('span');
        name.textContent = ser.name;
        const val = document.createElement('b');
        val.textContent = latest === undefined ? '–' : format(latest);
        item.append(key, name, val);
        legend.append(item);
      }
      if (!legend.isConnected) wrap.append(legend);
    }
    if (!details.isConnected) wrap.append(details);
  }

  function render() {
    const o = opts;
    const compact = !!o.compact;
    const W = Math.max(120, width);
    const H = tall();
    const depth = compact ? [5, 4] : [9, 7];
    const m = compact ? { l: 0, r: 6, t: 9, b: 2 } : { l: 46, r: 14, t: 14, b: 24 };
    let { times } = o;
    let series = o.series.map((ser) => ({ ...ser, color: resolve(ser.color) }));
    const step = o.step ?? (times.length > 1 ? times[1] - times[0] : 1);
    // Keep the original range even when a series starts late or columns are rebinned.
    const t0 = times[0] ?? 0;
    const t1 = (times[times.length - 1] ?? t0) + step;
    const calendar = o.kind === 'columns' && step >= 86400;
    let ends = [];
    if (o.kind === 'columns') ({ times, series, ends } = bin(times, series, Math.max(12, Math.floor((W - m.l - m.r) / 9)), step));
    const n = times.length;
    const stacked = o.kind === 'stack' || o.kind === 'columns';
    // stacked tops per index
    const tops = series.map(() => new Array(n).fill(null));
    const bases = series.map(() => new Array(n).fill(null));
    for (let i = 0; i < n; i++) {
      let acc = 0;
      series.forEach((s, si) => {
        const v = s.values[i];
        if (v === null || v === undefined) return;
        bases[si][i] = stacked ? acc : 0;
        acc = stacked ? acc + v : v;
        tops[si][i] = stacked ? acc : v;
      });
    }
    let maxV = 0;
    for (const col of tops) for (const v of col) if (v !== null && v > maxV) maxV = v;
    if (o.ref) maxV = Math.max(maxV, o.ref.value);
    const ticks = o.max !== undefined ? niceTicks(o.max, 4) : niceTicks(maxV * 1.08 || 1, compact ? 2 : 4);
    const yMax = ticks[ticks.length - 1];
    const pw = W - m.l - m.r;
    const ph = H - m.t - m.b;
    const x = (t) => m.l + ((t - t0) / (t1 - t0)) * pw;
    const slot = pw / Math.max(1, n);
    // Daily reports use labelled slots; metrics use the actual interval's centre on one time scale.
    const pointX = (i) => calendar ? m.l + slot * (i + 0.5)
      : x(o.kind === 'columns' ? (times[i] + ends[i]) / 2 : times[i] + step / 2);
    const y = (v) => m.t + ph - (v / yMax) * ph;
    geo = { times, series, ends, tops, pointX, m, W, H, n };

    const s = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': o.label });
    // grid + y labels
    for (const tv of ticks) {
      const yy = Math.round(y(tv)) + 0.5;
      s.append(el('line', { x1: m.l, x2: W - m.r, y1: yy, y2: yy, class: tv === 0 ? 'axis' : 'gridline' }));
      if (!compact) {
        const label = el('text', { x: m.l - 6, y: yy + 4, class: 'tick', 'text-anchor': 'end' });
        label.textContent = o.format(tv, true);
        s.append(label);
      }
    }
    // x labels
    if (!compact && n > 0) {
      const f = timeFmt(t1 - t0, calendar);
      const labels = [];
      if (calendar) {
        // Sample real buckets so the date, column, crosshair and tooltip agree.
        const count = Math.min(n, Math.max(1, Math.min(8, Math.floor(pw / 64))));
        for (let j = 0; j < count; j++) {
          const i = count === 1 ? 0 : Math.round(((n - 1) * j) / (count - 1));
          labels.push({ t: times[i], px: pointX(i) });
        }
      } else {
        for (const t of timeTicks(t0, t1, pw)) labels.push({ t, px: x(t) });
      }
      for (const { t, px } of labels) {
        const label = el('text', { x: px, y: H - 6, class: 'tick', 'text-anchor': 'middle' });
        label.textContent = f(t);
        s.append(label);
      }
    }
    if (o.ref) {
      const yy = Math.round(y(o.ref.value)) + 0.5;
      s.append(el('line', { x1: m.l, x2: W - m.r, y1: yy, y2: yy, class: 'ref' }));
      if (!compact) {
        const label = el('text', { x: W - m.r, y: yy - 5, class: 'tick ref-label', 'text-anchor': 'end' });
        label.textContent = o.ref.label;
        s.append(label);
      }
    }

    /** one series' faces, coloured from its own colour by the style sheet */
    const solid = (ser, ...faces) => {
      const g = el('g', { class: 'solid' });
      g.style.setProperty('--c', ser.color);
      g.append(...faces);
      s.append(g);
    };
    const side = (px, y0, y1, [dx, dy]) => el('path', { d: `M${px},${y0}V${y1}l${dx},${-dy}V${y0 - dy}Z`, class: 'side' });
    const most = pw / 2; // two px a sample: closer ones cannot be told apart, only cost time
    // blocks that stand on each other share their samples, or slivers would show between them
    const shared = o.kind === 'stack' ? pick(n, most, (i) => tops.reduce((a, col) => (col[i] === null ? a : Math.max(a ?? 0, col[i])), null)) : null;
    /** the stretches without a gap, as [x, top, base] */
    const runs = (si) => {
      const out = [[]];
      for (const i of shared ?? pick(n, most, (j) => tops[si][j])) {
        if (tops[si][i] === null) out.push([]);
        else out[out.length - 1].push([pointX(i), y(tops[si][i]), y(bases[si][i])]);
      }
      return out.filter((r) => r.length > 1);
    };
    if (o.kind === 'columns') {
      for (let i = 0; i < n; i++) {
        const span = calendar ? slot : x(ends[i]) - x(times[i]);
        const bw = Math.max(2, Math.min(24, span * 0.72));
        const deep = [Math.min(depth[0], bw * 0.5), Math.min(depth[1], bw * 0.4)];
        const cx = pointX(i);
        series.forEach((ser, si) => {
          const top = tops[si][i];
          const base = bases[si][i];
          if (top === null || top <= base) return;
          const [y0, y1] = [y(base), y(top)];
          if (y0 - y1 < 0.5) return;
          const [xL, xR] = [cx - bw / 2, cx + bw / 2];
          solid(ser, side(xR, y0, y1, deep), ...ribbon([[xL, y1], [xR, y1]], deep), el('path', { d: `M${xL},${y0}V${y1}H${xR}V${y0}Z`, class: 'front' }));
        });
      }
    } else {
      // blocks stand on each other (stack) or share the floor (area): a later one is drawn over an earlier one's top
      series.forEach((ser, si) => {
        for (const run of runs(si)) {
          const edge = run.map(([px, top]) => [px, top]);
          const path = (pts) => `M${pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join('L')}`;
          if (o.kind === 'line') {
            solid(ser, ...ribbon(edge, depth), el('path', { d: path(edge), class: 'edge' }));
            continue;
          }
          const [px, top, base] = run[run.length - 1];
          const front = `${path(edge)}L${run.slice().reverse().map(([bx, , by]) => `${bx.toFixed(1)},${by.toFixed(1)}`).join('L')}Z`;
          solid(ser, side(px, base, top, depth), ...ribbon(edge, depth), el('path', { d: front, class: 'front' }));
        }
      });
      // the grid again, faint, over the blocks' fronts: a value can be read without following a line past them
      if (o.kind !== 'line' && !compact) for (const tv of ticks.slice(1)) s.append(el('line', { x1: m.l, x2: W - m.r, y1: Math.round(y(tv)) + 0.5, y2: Math.round(y(tv)) + 0.5, class: 'gridline-on' }));
    }
    // crosshair + markers layer
    const cross = el('g', { class: 'cross', visibility: 'hidden' });
    cross.append(el('line', { y1: m.t, y2: H - m.b, class: 'cross-line' }));
    series.forEach((ser) => cross.append(el('circle', { r: 4, fill: ser.color, class: 'cross-dot' })));
    s.append(cross);
    geo.cross = cross;
    geo.y = y;

    if (svg) svg.replaceWith(s);
    else plot.prepend(s);
    svg = s;

    if (details.open) tabulate();
    if (index >= 0) show(Math.min(index, n - 1));
  }

  /** the table view, written when it is opened */
  function tabulate() {
    if (!geo) return;
    const { times, series, n } = geo;
    const table = document.createElement('table');
    const head = document.createElement('tr');
    for (const h of [tx('เวลา'), ...series.map((ser) => ser.name)]) {
      const th = document.createElement('th');
      th.textContent = h;
      head.append(th);
    }
    table.append(head);
    const rows = Math.min(24, n);
    for (let r = 0; r < rows; r++) {
      const i = Math.round(((n - 1) * r) / Math.max(1, rows - 1));
      const tr = document.createElement('tr');
      const td0 = document.createElement('td');
      td0.textContent = fullTime.format(new Date(times[i] * 1000));
      tr.append(td0);
      for (const ser of series) {
        const td = document.createElement('td');
        const v = ser.values[i];
        td.textContent = v === null || v === undefined ? '–' : opts.format(v);
        tr.append(td);
      }
      table.append(tr);
    }
    details.querySelector('table')?.remove();
    details.append(table);
  }
  details.addEventListener('toggle', () => details.open && tabulate());

  function show(i) {
    if (!geo || geo.n === 0) return;
    index = i;
    const { times, series, ends, tops, pointX, y, cross, W, m } = geo;
    const px = pointX(i);
    cross.setAttribute('visibility', 'visible');
    cross.querySelector('.cross-line').setAttribute('x1', px);
    cross.querySelector('.cross-line').setAttribute('x2', px);
    cross.querySelectorAll('.cross-dot').forEach((dot, si) => {
      const v = tops[si][i];
      dot.setAttribute('visibility', v === null || opts.kind === 'columns' ? 'hidden' : 'visible');
      if (v !== null) { dot.setAttribute('cx', px); dot.setAttribute('cy', y(v)); }
    });
    const step = opts.kind === 'columns' ? ends[i] - times[i] : (opts.step ?? 0);
    const head = div('tip-time', fullTime.format(new Date(times[i] * 1000)) + (step >= 120 ? tx(' · {0} นาที', Math.round(step / 60)) : ''));
    const rows = series.map((ser) => {
      const r = div('tip-row');
      const key = document.createElement('span');
      key.className = 'key key-line';
      key.style.background = ser.color;
      const v = document.createElement('b');
      const val = ser.values[i];
      v.textContent = val === null || val === undefined ? '–' : opts.format(val);
      const name = document.createElement('span');
      name.textContent = ser.name;
      r.append(key, v, name);
      return r;
    });
    tip.replaceChildren(head, ...rows);
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(W - tw, px + (px > W / 2 ? -tw - 12 : 12)))}px`;
    tip.style.top = `${m.t}px`;
  }
  function hide() {
    index = -1;
    tip.hidden = true;
    geo?.cross.setAttribute('visibility', 'hidden');
  }
  const nearest = (clientX) => {
    const r = plot.getBoundingClientRect();
    const px = clientX - r.left;
    let best = 0;
    let bd = Infinity;
    geo.times.forEach((_, i) => {
      const d = Math.abs(geo.pointX(i) - px);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };
  plot.tabIndex = 0;
  plot.setAttribute('aria-label', tx('{0} – ใช้ปุ่มลูกศรเพื่อดูค่า', initial.label));
  plot.addEventListener('pointermove', (e) => geo && show(nearest(e.clientX)));
  plot.addEventListener('pointerdown', (e) => geo && show(nearest(e.clientX)));
  plot.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide());
  plot.addEventListener('blur', hide);
  plot.addEventListener('keydown', (e) => {
    if (!geo) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const base = index < 0 ? geo.n - 1 : index;
      show(Math.max(0, Math.min(geo.n - 1, base + (e.key === 'ArrowLeft' ? -1 : 1))));
    } else if (e.key === 'Escape') hide();
  });
  const draw = () => { stale = false; render(); };
  const ask = () => {
    if (!stale || !close || !width) return;
    waiting.add(draw);
    turn ||= requestAnimationFrame(drawWaiting);
  };
  const change = () => { stale = true; frame(); ask(); };
  // the observers say how wide it is and whether it is near, without asking for a layout in the middle of a page's build
  const ro = new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w === width) return;
    width = w;
    stale = true;
    ask();
  });
  ro.observe(plot);
  told.set(plot, (is) => { close = is; ask(); });
  near.observe(plot);
  live.add(change);
  frame();
  return {
    update(next) {
      opts = { ...opts, ...next };
      change();
    },
    destroy() {
      ro.disconnect();
      near.unobserve(plot);
      waiting.delete(draw);
      live.delete(change);
    },
  };
}
