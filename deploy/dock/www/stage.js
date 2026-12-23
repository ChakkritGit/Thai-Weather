// The containers page's 3D stage: every container is a column on its app's plate, as high as the CPU or the memory it
// uses. Plain SVG drawn from a fixed camera, so it also works where WebGL is off (Lockdown Mode).
import { tx } from './i18n.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...children) => {
  const e = document.createElementNS(tag === 'div' || tag === 'span' || tag === 'b' ? 'http://www.w3.org/1999/xhtml' : SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  e.append(...children);
  return e;
};

const YAW = (19 * Math.PI) / 180;
const PITCH = (40 * Math.PI) / 180;
const [CY, SY, SP, CP] = [Math.cos(YAW), Math.sin(YAW), Math.sin(PITCH), Math.cos(PITCH)];
/** the floor's x (right), y (towards you) and z (up) on the picture */
const at = (x, y, z = 0) => [x * CY - y * SY, (x * SY + y * CY) * SP - z * CP];
const path = (points) => `M${points.map((p) => p.map((n) => n.toFixed(3)).join(' ')).join('L')}Z`;

const SIZE = 0.66; // a column on its 1 x 1 cell
const PAD = 0.24; // the plate around its cells
const GAP = 0.36;
const LABEL = 0.62; // floor in front of a plate, where its name lies
const HIGH = 3;
const FLAT = 0.07; // a container that uses next to nothing is still a pad

/** the three faces you see of a box standing at (x, y) */
function box(x, y, w, d, z0, z1) {
  return {
    front: path([at(x, y + d, z0), at(x + w, y + d, z0), at(x + w, y + d, z1), at(x, y + d, z1)]),
    side: path([at(x + w, y + d, z0), at(x + w, y, z0), at(x + w, y, z1), at(x + w, y + d, z1)]),
    top: path([at(x, y, z1), at(x + w, y, z1), at(x + w, y + d, z1), at(x, y + d, z1)]),
  };
}

/** Plates in rows no wider than `across`, each group's columns two deep. */
function arrange(groups, across) {
  let [x, y, deep] = [0, 0, 0];
  const plates = groups.map(([name, items]) => {
    const rows = items.length > 2 ? 2 : 1;
    const cols = Math.ceil(items.length / rows);
    const [w, d] = [cols + 2 * PAD, rows + 2 * PAD];
    if (x && x + w > across) { x = 0; y += deep + LABEL + GAP; deep = 0; }
    const plate = { name, x, y, w, d, cells: items.map((it, i) => ({ id: it.id, x: x + PAD + (i % cols) + (1 - SIZE) / 2, y: y + PAD + Math.floor(i / cols) + (1 - SIZE) / 2 })) };
    x += w + GAP;
    deep = Math.max(deep, d);
    return plate;
  });
  return plates;
}

const still = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * `update(items, valueOf, textOf)`: items are { id, name, group, tone } in the order they stand, valueOf(id) is 0..1 of
 * the stage's height (NaN = not known yet), textOf(id) what the callout says. `onPick(id)` hears which one was chosen,
 * `pick(id)` marks it.
 */
export function createStage(onPick) {
  const svg = el('svg', { class: 'stage-svg', role: 'group', 'aria-label': tx('คอนเทนเนอร์') });
  const tip = el('div', { class: 'stage-tip', 'aria-hidden': 'true' }, el('b'), el('span'));
  const root = el('div', { class: 'stage' }, svg, tip);
  const cols = new Map(); // id → its column
  let [key, items, textOf, pointed, picked, frame, scale, origin] = ['', [], () => '', null, null, 0, 1, [0, 0]];

  const draw = (c) => {
    const b = box(c.x, c.y, SIZE, SIZE, 0, c.h);
    c.front.setAttribute('d', b.front);
    c.side.setAttribute('d', b.side);
    c.top.setAttribute('d', b.top);
    const s = c.h * 0.62; // the light falls from the left, so the shadow runs to the right and back
    c.shadow.setAttribute('d', path([at(c.x, c.y + SIZE), at(c.x + SIZE, c.y + SIZE), at(c.x + SIZE + s, c.y + SIZE - s * 0.3), at(c.x + SIZE + s, c.y - s * 0.3), at(c.x + s, c.y - s * 0.3), at(c.x, c.y)]));
  };
  /** the callout: over the column you point at, else over the picked one */
  const say = () => {
    const id = pointed ?? picked;
    const c = cols.get(id);
    const item = items.find((i) => i.id === id);
    tip.hidden = !c || !item || !textOf(id);
    if (tip.hidden) return;
    tip.firstChild.textContent = item.name;
    tip.lastChild.textContent = textOf(id);
    const px = at(c.x + SIZE / 2, c.y + SIZE / 2)[0];
    const py = at(c.x, c.y, c.to)[1];
    const x = (px - origin[0]) * scale;
    const half = tip.offsetWidth / 2 + 4;
    tip.style.setProperty('left', `${Math.min(root.clientWidth - half, Math.max(half, x)).toFixed(1)}px`);
    tip.style.setProperty('top', `${((py - origin[1]) * scale).toFixed(1)}px`);
  };
  const point = (id) => { if (id !== pointed) { pointed = id; say(); } };

  const build = () => {
    const groups = [];
    for (const it of items) {
      const g = groups.find(([n]) => n === it.group);
      if (g) g[1].push(it); else groups.push([it.group, [it]]);
    }
    const width = root.clientWidth || 360;
    const plates = arrange(groups, width < 480 ? 7 : 12.5);
    const xs = plates.flatMap((p) => [at(p.x, p.y + p.d + LABEL)[0], at(p.x + p.w, p.y)[0]]);
    const left = Math.min(...xs);
    const right = Math.max(...xs);
    const top = Math.min(...plates.map((p) => at(p.x + PAD, p.y + PAD, HIGH)[1])) - 0.15;
    const bottom = Math.max(...plates.map((p) => at(p.x + p.w, p.y + p.d + 0.3)[1])) + 0.2;
    origin = [left - 0.2, top];
    scale = width / (right - left + 0.4);
    svg.setAttribute('viewBox', `${origin[0].toFixed(3)} ${top.toFixed(3)} ${(right - left + 0.4).toFixed(3)} ${(bottom - top).toFixed(3)}`);
    const name = (12 / scale).toFixed(3);
    const floor = plates.map((p) => {
      const b = box(p.x, p.y, p.w, p.d, -0.16, 0);
      const [tx0, ty0] = at(p.x + 0.06, p.y + p.d + 0.5);
      const label = el('text', { class: 'stage-name', 'font-size': name, transform: `matrix(${CY} ${SY * SP} ${-SY} ${CY * SP} ${tx0} ${ty0})` });
      label.textContent = p.name;
      return el('g', { class: 'plate' }, el('path', { class: 'front', d: b.front }), el('path', { class: 'side', d: b.side }), el('path', { class: 'top', d: b.top }), label);
    });
    const cells = plates.flatMap((p) => p.cells);
    const shadows = el('g', { class: 'shadows' });
    const stand = cells.map((cell) => {
      const c = cols.get(cell.id) ?? { h: 0, to: FLAT, from: 0, front: el('path', { class: 'front' }), side: el('path', { class: 'side' }), top: el('path', { class: 'top' }), shadow: el('path') };
      Object.assign(c, cell);
      if (!c.link) {
        c.link = el('g', { class: 'column', role: 'button', tabindex: '0', 'aria-pressed': 'false' }, c.side, c.front, c.top);
        c.link.addEventListener('click', () => onPick(cell.id));
        c.link.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(cell.id); } });
        c.link.addEventListener('pointerenter', () => point(cell.id));
        c.link.addEventListener('focus', () => point(cell.id));
        c.link.addEventListener('blur', () => point(null));
      }
      cols.set(cell.id, c);
      shadows.append(c.shadow);
      draw(c);
      return c;
    });
    for (const id of cols.keys()) if (!cells.some((c) => c.id === id)) cols.delete(id);
    // the far ones first, so that a near column covers them
    stand.sort((a, b) => a.x * SY + a.y * CY - (b.x * SY + b.y * CY));
    svg.replaceChildren(...floor, shadows, ...stand.map((c) => c.link));
  };
  svg.addEventListener('pointerleave', () => point(null));

  const grow = () => {
    cancelAnimationFrame(frame);
    const list = [...cols.values()];
    for (const c of list) c.from = c.h;
    const t0 = performance.now();
    const step = (now) => {
      const t = still.matches ? 1 : Math.min(1, (now - t0) / 800);
      const k = 1 - (1 - t) ** 4;
      for (const c of list) if (c.h !== c.to) { c.h = t < 1 ? c.from + (c.to - c.from) * k : c.to; draw(c); }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  const ro = new ResizeObserver(() => { if (items.length) { build(); say(); } });
  ro.observe(root);

  return {
    el: root,
    pick(id) {
      picked = id;
      for (const [k, c] of cols) c.link.setAttribute('aria-pressed', String(k === id));
      say();
    },
    update(next, valueOf, text) {
      items = next;
      textOf = text;
      const now = next.map((i) => `${i.group}/${i.id}`).join();
      if (now !== key) { key = now; build(); }
      for (const it of next) {
        const c = cols.get(it.id);
        const v = valueOf(it.id);
        c.to = Math.max(FLAT, (Number.isFinite(v) ? Math.min(1, v) : 0) * HIGH);
        c.link.setAttribute('aria-label', [it.name, text(it.id)].filter(Boolean).join(' '));
        c.link.setAttribute('data-tone', it.tone || 'off');
      }
      say();
      grow();
    },
  };
}

/** CPU and memory as two small columns for a container's row: `set(cpu, mem)`, each 0..1. */
export function miniColumns() {
  const [W, H, w, dx, dy] = [27, 30, 8, 3.4, 2.4];
  const faces = [0, 1].map(() => [el('path', { class: 'side' }), el('path', { class: 'front' }), el('path', { class: 'top' })]);
  const svg = el('svg', { class: 'mini-columns', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, ...faces.flat());
  return {
    el: svg,
    set(...values) {
      values.forEach((v, i) => {
        const x = 0.5 + i * 13.5;
        const h = 2 + (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0) * (H - dy - 3);
        const [side, front, top] = faces[i];
        const y = H - 0.5 - h;
        side.setAttribute('d', `M${x + w} ${y}l${dx} ${-dy}v${h}l${-dx} ${dy}Z`);
        front.setAttribute('d', `M${x} ${y}h${w}v${h}h${-w}Z`);
        top.setAttribute('d', `M${x} ${y}l${dx} ${-dy}h${w}l${-dx} ${dy}Z`);
      });
    },
  };
}
