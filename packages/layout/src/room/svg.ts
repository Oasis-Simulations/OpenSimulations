/** The room plan as a dimensioned floor plan drawing. North of the plan is up. */
import type { Door, PlacedUnit, PlanRoom, RoomPlan, RoomUse, V3 } from '@openline3d/core';
import { footprint, overlaps } from './doors';
import { isLot, isRoof } from './open';
import { WALL } from './rules';

export interface PlanSvgOptions {
  /** drawing units for one metre */
  scale?: number;
  theme?: 'light' | 'dark';
  /** dimension lines and scale bar */
  dims?: boolean;
  /** working space on the floor */
  clear?: boolean;
  /** trays and buried conductors */
  routes?: boolean;
  /** tags of units and names of rooms */
  labels?: boolean;
  /** where a visitor starts */
  start?: boolean;
}

type Rect = [number, number, number, number];

const THEMES = {
  light: {
    paper: '#ffffff',
    ink: '#20262d',
    soft: '#66707b',
    wall: '#2c333b',
    unit: '#ffffff',
    front: '#c2410c',
    zone: '#2563a8',
    tray: '#8a6d1f',
    buried: '#8a4b2a',
    ground: '#f1f3ec',
    pad: '#dfe2da',
    you: '#0f766e',
  },
  dark: {
    paper: '#14181d',
    ink: '#e8ecf0',
    soft: '#98a3ae',
    wall: '#c3ccd5',
    unit: '#2b333c',
    front: '#fb923c',
    zone: '#6aa8ea',
    tray: '#d1b45a',
    buried: '#cf8f68',
    ground: '#1a201d',
    pad: '#29302c',
    you: '#5eead4',
  },
};
const FILL: Record<'light' | 'dark', Record<RoomUse, string>> = {
  light: {
    'utility-yard': '#eef1e8',
    'generator-yard': '#eef1e8',
    'mv-room': '#fbeee6',
    'electrical-room': '#fdf8ea',
    'ups-room': '#eef3fb',
    'battery-room': '#eef3fb',
    'data-hall': '#ebf5f6',
    mechanical: '#eff0f6',
    corridor: '#f5f5f4',
    general: '#f6f3f0',
  },
  dark: {
    'utility-yard': '#1c2420',
    'generator-yard': '#1c2420',
    'mv-room': '#2b211c',
    'electrical-room': '#292519',
    'ups-room': '#1b2430',
    'battery-room': '#1b2430',
    'data-hall': '#17282b',
    mechanical: '#20222e',
    corridor: '#1d2126',
    general: '#24211f',
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const metres = (v: number) => `${(Math.round(v * 100) / 100).toFixed(2)}`;
/** Width of a text in units of its font size: a guess that is good enough for plain tags. */
const textWidth = (s: string) => [...s].reduce((n, c) => n + (/[A-Z0-9MW]/.test(c) ? 0.7 : /[ilI.,:'|-]/.test(c) ? 0.36 : 0.6), 0);

export function planSvg(plan: RoomPlan, options: PlanSvgOptions = {}): string {
  const { scale: S = 40, theme = 'light', dims = true, clear = true, routes = true, labels = true, start = true } = options;
  const T = THEMES[theme];
  const indoor = plan.rooms.filter((r) => !r.outdoor);
  const all = extent(plan.rooms.map((r) => r.rect));
  const shell = indoor.length ? extent(indoor.map((r) => r.rect)) : all;
  const pad = dims ? { l: 2.9, t: 1.7, r: 1.4, b: 3.85 } : { l: 1.4, t: 1.6, r: 1.4, b: 1.4 };
  const view: Rect = [all[0] - pad.l, all[1] - pad.t, all[2] + pad.r, all[3] + pad.b];
  const n = (v: number) => String(Math.round(v * S * 10) / 10);
  const X = (x: number) => n(x - view[0]);
  const Y = (z: number) => n(z - view[1]);
  const box = (r: Rect, attrs: string) => `<rect x="${X(r[0])}" y="${Y(r[1])}" width="${n(r[2] - r[0])}" height="${n(r[3] - r[1])}" ${attrs}/>`;
  const line = (x0: number, z0: number, x1: number, z1: number, attrs: string) => `<line x1="${X(x0)}" y1="${Y(z0)}" x2="${X(x1)}" y2="${Y(z1)}" ${attrs}/>`;
  const text = (x: number, z: number, size: number, s: string, attrs = '', turn = 0) =>
    `<text x="${X(x)}" y="${Y(z)}" font-size="${n(size)}" text-anchor="middle" dominant-baseline="central"${turn ? ` transform="rotate(${turn} ${X(x)} ${Y(z)})"` : ''} ${attrs}>${esc(s)}</text>`;
  // two drawings on one page must not share a pattern
  const zone = `zone-${theme}-${S}`;
  const out: string[] = [];
  const w = n(view[2] - view[0]);
  const h = n(view[3] - view[1]);
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Floor plan" font-family="ui-sans-serif, system-ui, 'Segoe UI', Arial, sans-serif">`,
    `<defs><pattern id="${zone}" width="${n(0.22)}" height="${n(0.22)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${n(0.22)}" stroke="${T.zone}" stroke-width="${n(0.03)}" opacity="0.35"/></pattern></defs>`,
    `<rect width="${w}" height="${h}" fill="${T.paper}"/>`,
  );

  // ------------------------------------------------ rooms
  out.push('<g class="rooms">');
  const roof = plan.rooms.filter(isRoof);
  const over = new Set(roof.map((r) => r.id));
  for (const r of plan.rooms) if (!over.has(r.id)) out.push(box(r.rect, `fill="${FILL[theme][r.use]}" data-room="${esc(r.id)}"`));
  out.push('</g>');
  const floor = plan.units.map((u) => ({ u, r: footprint(u) }));
  const outdoor = new Set(plan.rooms.filter((r) => r.outdoor && !over.has(r.id)).map((r) => r.id));
  out.push(
    '<g class="pads">',
    ...floor.filter((f) => outdoor.has(f.u.room)).map((f) => box(grow(f.r, 0.2), `fill="${T.pad}" stroke="${T.soft}" stroke-width="${n(0.02)}"`)),
    '</g>',
  );
  if (clear)
    out.push(
      '<g class="clear">',
      ...plan.clear
        .filter((c) => !floor.some((f) => f.u.key === c.unit && over.has(f.u.room)))
        .map((c) =>
          box(c.rect, `fill="url(#${zone})" stroke="${T.zone}" stroke-width="${n(0.02)}" stroke-opacity="0.6" stroke-dasharray="${n(0.12)} ${n(0.08)}" data-unit="${esc(c.unit)}"`),
        ),
      '</g>',
    );

  // ------------------------------------------------ fences, walls, openings
  out.push('<g class="fences" fill="none">');
  for (const r of plan.rooms)
    if (r.outdoor && !isLot(r) && !over.has(r.id)) out.push(box(r.rect, `stroke="${T.soft}" stroke-width="${n(0.05)}" stroke-dasharray="${n(0.45)} ${n(0.12)}"`));
  out.push('</g>', `<g class="walls" fill="none" stroke="${T.wall}" stroke-width="${n(WALL)}">`);
  for (const r of indoor) out.push(box(r.rect, ''));
  out.push('</g>', '<g class="doors">');
  for (const d of plan.doors) out.push(doorOf(d, plan.rooms, { T, theme, X, Y, n, line }));
  out.push('</g>');

  // ------------------------------------------------ units
  out.push('<g class="units">');
  for (const { u, r } of floor) {
    if (over.has(u.room)) continue;
    out.push(`<g data-unit="${esc(u.key)}">`, box(r, `fill="${T.unit}" stroke="${T.ink}" stroke-width="${n(0.03)}"`));
    const f = frontEdge(u, r);
    out.push(line(...f, `stroke="${T.front}" stroke-width="${n(0.07)}"`), '</g>');
  }
  out.push('</g>');

  // what is overhead is broken, the way plans show it
  for (const q of roof) {
    const broken = `fill="none" stroke="${T.soft}" stroke-width="${n(0.04)}" stroke-dasharray="${n(0.3)} ${n(0.15)}"`;
    out.push(`<g class="roof">`, box(q.rect, `${broken} data-room="${esc(q.id)}"`));
    for (const { u, r } of floor) if (u.room === q.id) out.push(`<g data-unit="${esc(u.key)}">`, box(r, `${broken} stroke-opacity="0.8"`), '</g>');
    out.push('</g>');
  }

  if (routes) {
    out.push(`<g class="buried" fill="none" stroke="${T.buried}" stroke-width="${n(0.045)}" stroke-dasharray="${n(0.2)} ${n(0.1)}" stroke-linejoin="round">`);
    for (const r of plan.routes) if (r.kind === 'underground') for (const run of buried(r.pts)) out.push(`<polyline points="${flat(run, X, Y)}"/>`);
    out.push('</g>', `<g class="busway" fill="none" stroke="${T.front}" stroke-width="${n(0.14)}" stroke-opacity="0.45">`);
    for (const r of plan.routes) if (r.kind === 'busway') out.push(`<polyline points="${flat(r.pts, X, Y)}"/>`);
    out.push('</g>', `<g class="trays" fill="${T.tray}" fill-opacity="0.16" stroke="${T.tray}" stroke-opacity="0.75" stroke-width="${n(0.02)}">`);
    for (const t of plan.trays)
      out.push(
        box(grow([Math.min(t.a[0], t.b[0]), Math.min(t.a[2], t.b[2]), Math.max(t.a[0], t.b[0]), Math.max(t.a[2], t.b[2])], t.width / 2, Math.abs(t.a[2] - t.b[2]) < 1e-6), ''),
      );
    out.push('</g>');
  }

  if (start) {
    const [ex, , ez] = plan.start.eye;
    const a = Math.atan2(plan.start.at[2] - ez, plan.start.at[0] - ex);
    const p = (t: number, l: number) => `${X(ex + Math.cos(t) * l)} ${Y(ez + Math.sin(t) * l)}`;
    out.push(
      `<g class="start" fill="${T.you}"><path d="M${X(ex)} ${Y(ez)}L${p(a - 0.5, 1.3)}A${n(1.3)} ${n(1.3)} 0 0 1 ${p(a + 0.5, 1.3)}Z" opacity="0.28"/><circle cx="${X(ex)}" cy="${Y(ez)}" r="${n(0.16)}"/></g>`,
    );
  }

  // ------------------------------------------------ text
  if (labels) {
    const taken: Rect[] = [
      ...floor.map((f) => f.r),
      ...plan.doors.map((d): Rect => {
        const [hx, hz] = d.along === 'x' ? [d.width / 2, 1] : [1, d.width / 2];
        return [d.at[0] - hx, d.at[1] - hz, d.at[0] + hx, d.at[1] + hz];
      }),
    ];
    out.push(`<g class="tags" fill="${T.ink}" paint-order="stroke" stroke="${T.unit}" stroke-width="${n(0.06)}" stroke-linejoin="round" font-weight="600">`);
    for (const { u, r } of floor) {
      if (over.has(u.room)) continue;
      const [w0, d0] = [r[2] - r[0], r[3] - r[1]];
      const cx = (r[0] + r[2]) / 2;
      const cz = (r[1] + r[3]) / 2;
      const len = textWidth(u.tag);
      const flatSize = Math.min(0.42, (w0 * 0.9) / len, d0 * 0.6);
      const upSize = Math.min(0.42, (d0 * 0.9) / len, w0 * 0.6);
      if (Math.max(flatSize, upSize) >= 0.17) out.push(flatSize >= upSize * 0.75 ? text(cx, cz, flatSize, u.tag) : text(cx, cz, upSize, u.tag, '', -90));
      else {
        // too small to write in: beside its front
        const size = 0.2;
        const q: [number, number] = [Math.sin(u.rotY), Math.cos(u.rotY)];
        const off = (Math.abs(q[0]) > 0.5 ? w0 : d0) / 2 + 0.1 + (len * size) / 2;
        const x = cx + q[0] * off;
        const z = cz + q[1] * off;
        out.push(text(x, z, size, u.tag, '', Math.abs(q[1]) > 0.5 ? -90 : 0));
        const long = (len * size) / 2;
        taken.push(Math.abs(q[1]) > 0.5 ? [x - size / 2, z - long, x + size / 2, z + long] : [x - long, z - size / 2, x + long, z + size / 2]);
      }
    }
    out.push('</g>', '<g class="names">');
    for (const r of plan.rooms) if (!over.has(r.id)) out.push(nameOf(r, taken, { T, theme, text }));
    // the strip lies over the gear, so its text goes on the open side of the wall
    for (const r of roof) {
      const tags = plan.units.filter((u) => u.room === r.id).map((u) => u.tag);
      out.push(
        text(
          (r.rect[0] + r.rect[2]) / 2,
          r.rect[1] - 0.3,
          0.26,
          `${r.name}: ${tags.length > 4 ? `${tags.slice(0, 4).join(', ')} and ${tags.length - 4} more` : tags.join(', ')}`,
          `fill="${T.soft}"`,
        ),
      );
    }
    out.push('</g>');
  }

  if (dims) out.push(dimensions(indoor, shell, all, { T, n, X, Y, line, text }));
  out.push('</svg>');
  return out.join('\n');
}

const extent = (rs: Rect[]): Rect => [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
/** Grow a rectangle; with `alongX` only across x, for a segment that already has its length. */
function grow(r: Rect, by: number, alongX?: boolean): Rect {
  if (alongX === undefined) return [r[0] - by, r[1] - by, r[2] + by, r[3] + by];
  return alongX ? [r[0], r[1] - by, r[2], r[3] + by] : [r[0] - by, r[1], r[2] + by, r[3]];
}
const flat = (pts: [number, number, number][], X: (v: number) => string, Y: (v: number) => string) => pts.map((p) => `${X(p[0])},${Y(p[2])}`).join(' ');

/** The runs of a route that lie in the ground. */
function buried(pts: V3[]): V3[][] {
  const out: V3[][] = [];
  let run: V3[] = [];
  for (const p of pts) {
    if (p[1] < 0) run.push(p);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  }
  if (run.length) out.push(run);
  return out.filter((r) => r.length > 1);
}

function frontEdge(u: PlacedUnit, r: Rect): [number, number, number, number] {
  const x = Math.sin(u.rotY);
  const z = Math.cos(u.rotY);
  if (Math.abs(z) > 0.5) return z > 0 ? [r[0], r[3], r[2], r[3]] : [r[0], r[1], r[2], r[1]];
  return x > 0 ? [r[2], r[1], r[2], r[3]] : [r[0], r[1], r[0], r[3]];
}

interface Pen {
  T: (typeof THEMES)['light'];
  n: (v: number) => string;
  X: (v: number) => string;
  Y: (v: number) => string;
  line: (x0: number, z0: number, x1: number, z1: number, attrs: string) => string;
  text: (x: number, z: number, size: number, s: string, attrs?: string, turn?: number) => string;
}

/** An opening in the wall, the leaves standing open towards the way out, and their swing. */
function doorOf(d: Door, rooms: PlanRoom[], p: Omit<Pen, 'text'> & { theme: 'light' | 'dark' }): string {
  const { T, X, Y, n } = p;
  const room = (id: string | null) => rooms.find((r) => r.id === id);
  const [a, b] = d.between.map(room) as [PlanRoom | undefined, PlanRoom | undefined];
  const gate = !!(a ?? b)?.outdoor && (!a || !b);
  // rank of the way out: open ground, then a yard, then a corridor
  const way = (r: PlanRoom | undefined) => (!r ? 3 : r.outdoor ? 2 : r.use === 'corridor' ? 1 : 0);
  const to = way(a) > way(b) ? -1 : 1;
  const half = d.width / 2;
  const t = gate ? 0.08 : WALL + 0.02;
  const along = d.along === 'x';
  const at = (s: number, o: number): [number, number] => (along ? [d.at[0] + s, d.at[1] + o] : [d.at[0] + o, d.at[1] + s]);
  const [x0, z0] = at(-half, -t / 2);
  const [x1, z1] = at(half, t / 2);
  const inner = a && !a.outdoor ? a : (b ?? a)!;
  const parts = [`<rect x="${X(x0)}" y="${Y(z0)}" width="${n(x1 - x0)}" height="${n(z1 - z0)}" fill="${FILL[p.theme][inner.use]}"/>`];
  const leaves = d.width > 1.2 ? [-1, 1] : [-1];
  const len = d.width / leaves.length;
  for (const s of leaves) {
    const hinge = at(s * half, (to * t) / 2);
    const tip = at(s * half, to * (t / 2 + len));
    const shut = at(s * (half - len), (to * t) / 2);
    const cross = (tip[0] - hinge[0]) * (shut[1] - hinge[1]) - (tip[1] - hinge[1]) * (shut[0] - hinge[0]);
    parts.push(
      `<path d="M${X(tip[0])} ${Y(tip[1])}A${n(len)} ${n(len)} 0 0 ${cross > 0 ? 1 : 0} ${X(shut[0])} ${Y(shut[1])}" fill="none" stroke="${T.soft}" stroke-width="${n(0.02)}"/>`,
      p.line(hinge[0], hinge[1], tip[0], tip[1], `stroke="${T.ink}" stroke-width="${n(0.05)}"`),
    );
  }
  return `<g data-door="${esc(d.between.map((x) => x ?? 'outdoors').join(' '))}">${parts.join('')}</g>`;
}

/** Room name and size on free floor, as near to the middle as it fits. */
function nameOf(r: PlanRoom, taken: Rect[], p: { T: Pen['T']; theme: 'light' | 'dark'; text: Pen['text'] }): string {
  const size = `${metres(r.rect[2] - r.rect[0])} x ${metres(r.rect[3] - r.rect[1])} m`;
  const cx = (r.rect[0] + r.rect[2]) / 2;
  const cz = (r.rect[1] + r.rect[3]) / 2;
  const near = taken.filter((t) => overlaps(t, r.rect));
  const words = r.name.split(' ');
  const half = Math.ceil(words.length / 2);
  const forms = [[r.name], ...(words.length > 1 ? [[words.slice(0, half).join(' '), words.slice(half).join(' ')]] : [])];
  for (const fs of [0.5, 0.42, 0.34, 0.28])
    for (const lines of forms) {
      const w = Math.max(...lines.map((l) => textWidth(l) * fs), textWidth(size) * fs * 0.72) + 0.15;
      const h = lines.length * fs * 1.15 + fs * 0.95;
      if (w > r.rect[2] - r.rect[0] - 0.4 || h > r.rect[3] - r.rect[1] - 0.4) continue;
      let win: { x: number; z: number; off: number } | null = null;
      for (let x = r.rect[0] + 0.2 + w / 2; x <= r.rect[2] - 0.2 - w / 2 + 1e-6; x += 0.15)
        for (let z = r.rect[1] + 0.2 + h / 2; z <= r.rect[3] - 0.2 - h / 2 + 1e-6; z += 0.1) {
          const off = Math.abs(x - cx) + Math.abs(z - cz);
          if (win && off >= win.off) continue;
          const b: Rect = [x - w / 2, z - h / 2, x + w / 2, z + h / 2];
          if (!near.some((t) => overlaps(t, b))) win = { x, z, off };
        }
      if (!win) continue;
      const top = win.z - h / 2;
      const halo = `paint-order="stroke" stroke="${FILL[p.theme][r.use]}" stroke-width="5" stroke-linejoin="round"`;
      return [
        ...lines.map((l, i) => p.text(win.x, top + fs * (0.6 + i * 1.15), fs, l, `fill="${p.T.ink}" ${halo} font-weight="650"`)),
        p.text(win.x, top + fs * (lines.length * 1.15 + 0.4), fs * 0.72, size, `fill="${p.T.soft}" ${halo}`),
      ].join('');
    }
  return '';
}

function dimensions(indoor: PlanRoom[], shell: Rect, all: Rect, p: Pen): string {
  const { T, n, line, text } = p;
  const pen = `stroke="${T.soft}" stroke-width="${n(0.025)}"`;
  const out: string[] = ['<g class="dims">'];
  const chain = (marks: number[], at: number, along: 'x' | 'z', from: number) => {
    const m = [...new Set(marks.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
    const L = (a: number, b: number, c: number, d: number) => (along === 'x' ? line(a, b, c, d, pen) : line(b, a, d, c, pen));
    m.forEach((v, i) => {
      out.push(L(v, from + Math.sign(at - from) * 0.25, v, at + Math.sign(at - from) * 0.12));
      out.push(L(v - 0.09, at + 0.09, v + 0.09, at - 0.09));
      if (!i) return;
      const a = m[i - 1]!;
      out.push(L(a, at, v, at));
      const fs = Math.min(0.3, (v - a) / 3);
      if (fs < 0.16) return;
      out.push(along === 'x' ? text((a + v) / 2, at - 0.22, fs, metres(v - a), `fill="${T.ink}"`) : text(at - 0.22, (a + v) / 2, fs, metres(v - a), `fill="${T.ink}"`, -90));
    });
  };
  const rs = indoor.length ? indoor.map((r) => r.rect) : [all];
  const south = rs.filter((r) => Math.abs(r[3] - shell[3]) < 0.01);
  const west = rs.filter((r) => r[0] < shell[0] + 1.5);
  chain(
    south.flatMap((r) => [r[0], r[2]]),
    shell[3] + 1.5,
    'x',
    shell[3],
  );
  if (south.length > 1 || Math.abs(south[0]![2] - south[0]![0] - shell[2] + shell[0]) > 0.01) chain([shell[0], shell[2]], shell[3] + 2.25, 'x', shell[3] + 1.5);
  chain(
    west.flatMap((r) => [r[1], r[3]]),
    shell[0] - 1.3,
    'z',
    shell[0],
  );
  if (west.length > 1) chain([shell[1], shell[3]], shell[0] - 2.1, 'z', shell[0] - 1.3);
  // scale bar
  const bar = shell[2] - shell[0] > 12 ? 5 : 2;
  const x = shell[0];
  const z = shell[3] + 3;
  for (let i = 0; i < bar; i++)
    out.push(`<rect x="${p.X(x + i)}" y="${p.Y(z)}" width="${n(1)}" height="${n(0.12)}" fill="${i % 2 ? T.paper : T.ink}" stroke="${T.ink}" stroke-width="${n(0.02)}"/>`);
  out.push(text(x, z + 0.4, 0.26, '0', `fill="${T.soft}"`), text(x + bar, z + 0.4, 0.26, `${bar} m`, `fill="${T.soft}"`));
  out.push('</g>');
  return out.join('\n');
}
