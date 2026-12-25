/**
 * A drawing page as plain geometry, the same for PDF and DXF. x runs right, y runs down.
 * Curves arrive as circles and arcs wherever they are ones, however the file drew them.
 */
import { ImportError, LIMITS } from './limits';

export type P = [number, number];
export type Box = [number, number, number, number];

export interface Style {
  w: number;
  dash: boolean;
  /** 0xrrggbb */
  color: number;
}
export interface Seg extends Style {
  a: P;
  b: P;
  /** pieces that were drawn in one go share a number */
  path: number;
  /** a thin filled shape, not a stroke */
  solid?: boolean;
}
export interface Arc extends Style {
  c: P;
  r: number;
  p0: P;
  p1: P;
  /** a point half way along */
  mid: P;
  /** radians, always positive */
  sweep: number;
  path: number;
}
export interface Circle extends Style {
  c: P;
  r: number;
  filled: boolean;
}
/** A closed shape filled with ink. */
export interface Fill {
  pts: P[];
  box: Box;
  color: number;
}
export interface Text {
  s: string;
  /** degrees, 0 reads to the right, 90 reads upwards */
  rot: number;
  /** letter height */
  h: number;
  box: Box;
  /** read from the shape of pen strokes, so a letter can be wrong */
  drawn?: boolean;
  /** where the foot of the first letter stands, the type size and the length, for the picture of a page that only its file describes */
  set?: { at: P; size: number; run: number };
}
/** A symbol the file names itself, such as a DXF block. */
export interface Placed {
  name: string;
  attrs: Record<string, string>;
  box: Box;
}
export interface Drawing {
  w: number;
  h: number;
  segs: Seg[];
  arcs: Arc[];
  circles: Circle[];
  fills: Fill[];
  texts: Text[];
  placed: Placed[];
  /** the looks of `placed`, for the underlay only */
  shown?: Drawing;
  /** pictures on the page as a share of its area; near 1 with no lines means a scan */
  imageShare: number;
}
export const emptyDrawing = (w: number, h: number): Drawing => ({ w, h, segs: [], arcs: [], circles: [], fills: [], texts: [], placed: [], imageShare: 0 });

export const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const boxOf = (pts: readonly P[]): Box => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
};
export const join = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
export const grow = (b: Box, d: number): Box => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
export const hits = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
export const inside = (p: P, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
export const within = (a: Box, b: Box) => a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
export const mid = (b: Box): P => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
/** gap between two boxes, 0 when they touch */
export const gap = (a: Box, b: Box) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

/** Finds the one that stands for the group of i, where `up` leads from each member to the next. */
export const rootIn =
  (up: number[]) =>
  (i: number): number => {
    let r = i;
    while (up[r] !== r) r = up[r]!;
    while (up[i] !== r) [up[i], i] = [r, up[i]!];
    return r;
  };

/** A turn, a scale and a shift of the page, in the order that PDF writes them. */
export type M = [number, number, number, number, number, number];
export const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
export const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function circleBy(a: P, b: P, c: P): { c: P; r: number } | null {
  const bx = b[0] - a[0],
    by = b[1] - a[1],
    cx = c[0] - a[0],
    cy = c[1] - a[1];
  const d = 2 * (bx * cy - by * cx);
  if (Math.abs(d) < 1e-9) return null;
  const b2 = bx * bx + by * by,
    c2 = cx * cx + cy * cy;
  const x = (cy * b2 - by * c2) / d,
    y = (bx * c2 - cx * b2) / d;
  return { c: [a[0] + x, a[1] + y], r: Math.hypot(x, y) };
}

const bez = (p: P[], t: number): P => {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [k[0]! * p[0]![0] + k[1]! * p[1]![0] + k[2]! * p[2]![0] + k[3]! * p[3]![0], k[0]! * p[0]![1] + k[1]! * p[1]![1] + k[2]! * p[2]![1] + k[3]! * p[3]![1]];
};

/** One run of a path: straight to the next point, or a curve through two control points. */
export type Step = { to: P; c1?: P; c2?: P };
export interface Ink extends Style {
  stroke: boolean;
  fill: boolean;
  fillColor: number;
}

const WHITE = 0xf4f4f4;
const pale = (c: number) => ((c >> 16) & 255) >= WHITE >> 16 && ((c >> 8) & 255) >= ((WHITE >> 8) & 255) && (c & 255) >= (WHITE & 255);

/** Takes paths in page space and sorts them into segments, arcs, circles and filled shapes. */
export class Sink {
  readonly out: Drawing;
  private paths = 0;
  count = 0;
  constructor(out: Drawing) {
    this.out = out;
  }

  path(start: P, steps: Step[], closed: boolean, ink: Ink): void {
    const path = this.paths++;
    const pts: P[] = [start];
    // true where the piece that ends at this point is part of a curve
    const curved: boolean[] = [false];
    let from = start;
    for (const s of steps) {
      if (s.c1 && s.c2) {
        const p = [from, s.c1, s.c2, s.to];
        const flat = (q: P) => {
          const dx = s.to[0] - from[0],
            dy = s.to[1] - from[1],
            l = Math.hypot(dx, dy);
          return l > 1e-6 ? Math.abs((q[0] - from[0]) * dy - (q[1] - from[1]) * dx) / l : dist(q, from);
        };
        const bow = Math.max(flat(s.c1), flat(s.c2));
        if (bow < 0.02) {
          pts.push(s.to);
          curved.push(false);
        } else {
          for (let i = 1; i <= 6; i++) {
            pts.push(i === 6 ? s.to : bez(p, i / 6));
            curved.push(true);
          }
        }
      } else if (dist(from, s.to) > 1e-4) {
        pts.push(s.to);
        curved.push(false);
      }
      from = s.to;
    }
    if (closed && dist(from, start) > 1e-3) {
      pts.push(start);
      curved.push(false);
    }
    this.count += pts.length;
    const style: Style = { w: ink.w, dash: ink.dash, color: ink.color };
    if (pts.length === 1) {
      // a zero-length stroke with a round pen is a dot
      if (ink.stroke && ink.w > 0.5) this.out.circles.push({ c: start, r: ink.w / 2, filled: true, ...style });
      return;
    }
    if (ink.fill && !pale(ink.fillColor)) this.fill(pts, ink, path);
    // a solid shape with an edge of its own color has no outline worth reading
    const solid = ink.fill && ink.fillColor === ink.color;
    if (ink.stroke && !solid && !pale(ink.color)) this.stroke(pts, curved, style, path);
  }

  private fill(pts: P[], ink: Ink, path: number): void {
    const box = boxOf(pts);
    const w = box[2] - box[0],
      h = box[3] - box[1];
    const c = mid(box);
    const long = Math.max(w, h),
      thin = Math.min(w, h);
    const style: Style = { w: thin, dash: false, color: ink.fillColor };
    if (pts.length >= 7 && thin > 0 && long / thin < 1.25) {
      const r = (w + h) / 4;
      if (pts.every((p) => Math.abs(dist(p, c) - r) < 0.14 * r + 0.02)) {
        this.out.circles.push({ c, r, filled: true, ...style });
        return;
      }
    }
    const corners = pts.length > 1 && dist(pts[0]!, pts[pts.length - 1]!) < 1e-3 ? pts.slice(0, -1) : pts;
    if (corners.length === 4) {
      // a thin four-sided shape is a line with a width, at any angle
      const [p, q, s, t] = corners as [P, P, P, P];
      const e1 = dist(p, q),
        e2 = dist(q, s);
      const [m0, m1, len, wid] = e1 >= e2 ? [half(p, t), half(q, s), e1, e2] : [half(p, q), half(s, t), e2, e1];
      if (len > 4 * wid && wid < 14) {
        this.out.segs.push({ a: m0, b: m1, ...style, w: wid, path, solid: true });
        return;
      }
    }
    // so is a level or upright bar whose outline has a few points too many
    if (corners.length > 4 && corners.length <= 8 && thin > 0 && thin < 14 && long > 8 * thin) {
      const [a, b]: [P, P] =
        w > h
          ? [
              [box[0], c[1]],
              [box[2], c[1]],
            ]
          : [
              [c[0], box[1]],
              [c[0], box[3]],
            ];
      this.out.segs.push({ a, b, ...style, path, solid: true });
      return;
    }
    this.out.fills.push({ pts: corners, box, color: ink.fillColor });
  }

  private stroke(pts: P[], curved: boolean[], style: Style, path: number): void {
    for (const part of splitArcs(pts, curved)) {
      if (part.kind === 'line') this.out.segs.push({ a: part.a, b: part.b, ...style, path });
      else pushArc(this.out, part.pts, part.c, part.r, style, path);
    }
  }
}
const half = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

type Part = { kind: 'line'; a: P; b: P } | { kind: 'arc'; pts: P[]; c: P; r: number };

/**
 * CAD programs often plot a circle as a chain of short straight lines. Find the runs that lie on
 * one circle and turn the same way, and give them back as arcs.
 */
export function splitArcs(pts: readonly P[], curved?: readonly boolean[]): Part[] {
  const out: Part[] = [];
  const n = pts.length;
  let i = 0;
  while (i < n - 1) {
    let best = -1;
    let bestC: { c: P; r: number } | null = null;
    if (i + 3 < n) {
      const l0 = dist(pts[i]!, pts[i + 1]!);
      const turn = (k: number) => {
        const [a, b, c] = [pts[k - 1]!, pts[k]!, pts[k + 1]!];
        const x = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        const y = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
        return Math.atan2(x, y);
      };
      const t0 = turn(i + 1);
      if (Math.abs(t0) > 0.02 && Math.abs(t0) < 0.82) {
        let j = i + 1;
        let total = 0;
        while (j + 1 < n) {
          const t = turn(j);
          const l = dist(pts[j]!, pts[j + 1]!);
          if (Math.sign(t) !== Math.sign(t0) || Math.abs(t) > 0.82 || Math.abs(t) < 0.3 * Math.abs(t0) || Math.abs(t) > 3.2 * Math.abs(t0) || l > 3 * l0 || l < l0 / 3) break;
          total += Math.abs(t);
          j++;
          if (total > 2 * Math.PI + 0.2) break;
        }
        if (j - i >= 3) {
          const c = circleBy(pts[i]!, pts[i + Math.floor((j - i) / 2.4)]!, pts[i + Math.floor((2 * (j - i)) / 2.4)]!);
          if (c) {
            let ok = true;
            for (let k = i; k <= j; k++) if (Math.abs(dist(pts[k]!, c.c) - c.r) > 0.05 * c.r + 0.03) ok = false;
            const bent = total > 0.5 || (curved?.[i + 1] ?? false);
            if (ok && bent) {
              best = j;
              bestC = c;
            }
          }
        }
      }
    }
    if (best > 0 && bestC) {
      out.push({ kind: 'arc', pts: pts.slice(i, best + 1) as P[], c: bestC.c, r: bestC.r });
      i = best;
    } else {
      out.push({ kind: 'line', a: pts[i]!, b: pts[i + 1]! });
      i++;
    }
  }
  return out;
}

function pushArc(out: Drawing, pts: P[], c: P, r: number, style: Style, path: number): void {
  let sweep = 0;
  for (let k = 1; k < pts.length; k++) {
    const d = Math.min(1, dist(pts[k - 1]!, pts[k]!) / (2 * r));
    sweep += 2 * Math.asin(d);
  }
  if (sweep > 2 * Math.PI - 0.35) out.circles.push({ c, r, filled: false, ...style });
  else out.arcs.push({ c, r, p0: pts[0]!, p1: pts[pts.length - 1]!, mid: pts[Math.floor(pts.length / 2)]!, sweep, path, ...style });
}

/**
 * Second pass over a whole page: chain short strokes that were drawn one by one into arcs, and
 * put arcs of one circle together.
 */
export function tidy(d: Drawing, unit: number): void {
  // what was plotted twice, for a bold look or by mistake, counts once
  const once = <T>(list: T[], key: (x: T) => number[]): T[] => {
    const seen = new Set<string>();
    return list.filter((x) => {
      const k = key(x)
        .map((v) => Math.round(v * 20))
        .join();
      return !seen.has(k) && !!seen.add(k);
    });
  };
  d.fills = once(d.fills, (f) => f.pts.flat());
  d.segs = once(d.segs, (s) => (s.a[0] < s.b[0] || (s.a[0] === s.b[0] && s.a[1] <= s.b[1]) ? [...s.a, ...s.b, s.w] : [...s.b, ...s.a, s.w]));
  joinFills(d, unit);
  const key = (p: P) => `${Math.round(p[0] * 12)},${Math.round(p[1] * 12)}`;
  const short: number[] = [];
  d.segs.forEach((s, i) => {
    if (!s.dash && dist(s.a, s.b) < 0.9 * unit) short.push(i);
  });
  const at = new Map<string, number[]>();
  const add = (k: string, i: number) => {
    const l = at.get(k);
    if (l) l.push(i);
    else at.set(k, [i]);
  };
  for (const i of short) {
    add(key(d.segs[i]!.a), i);
    add(key(d.segs[i]!.b), i);
  }
  const used = new Set<number>();
  const drop = new Set<number>();
  for (const i of short) {
    if (used.has(i)) continue;
    const chain: P[] = [d.segs[i]!.a, d.segs[i]!.b];
    const ids = [i];
    used.add(i);
    for (const end of [1, 0]) {
      for (;;) {
        const tip = end ? chain[chain.length - 1]! : chain[0]!;
        const next = (at.get(key(tip)) ?? []).filter((k) => !used.has(k));
        if (next.length !== 1 || (at.get(key(tip)) ?? []).length !== 2) break;
        const k = next[0]!;
        const s = d.segs[k]!;
        const far = key(s.a) === key(tip) ? s.b : s.a;
        used.add(k);
        if (end) {
          chain.push(far);
          ids.push(k);
        } else {
          chain.unshift(far);
          ids.unshift(k);
        }
        if (chain.length > 400) break;
      }
    }
    if (ids.length < 4) continue;
    const parts = splitArcs(chain);
    if (!parts.some((p) => p.kind === 'arc')) continue;
    const style = d.segs[i]!;
    let k = 0;
    for (const p of parts) {
      if (p.kind === 'line') k++;
      else {
        for (let q = 0; q < p.pts.length - 1; q++) drop.add(ids[k++]!);
        pushArc(d, p.pts, p.c, p.r, { w: style.w, dash: false, color: style.color }, style.path);
      }
    }
  }
  if (drop.size) d.segs = d.segs.filter((_, i) => !drop.has(i));

  const groups = new Map<string, Arc[]>();
  for (const a of once(d.arcs, (q) => [...q.c, q.r, ...q.mid, q.sweep])) {
    const k = `${Math.round(a.c[0] * 4)},${Math.round(a.c[1] * 4)},${Math.round(a.r * 4)}`;
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }
  const keep: Arc[] = [];
  for (const g of groups.values()) {
    let rest = g;
    while (rest.length) {
      let a = rest[0]!;
      rest = rest.slice(1);
      for (let again = true; again; ) {
        again = false;
        for (const b of rest) {
          const tol = 0.05 * a.r + 0.05;
          let m: Arc | null = null;
          if (dist(a.p1, b.p0) < tol) m = { ...a, p1: b.p1, mid: a.p1, sweep: a.sweep + b.sweep };
          else if (dist(b.p1, a.p0) < tol) m = { ...a, p0: b.p0, mid: a.p0, sweep: a.sweep + b.sweep };
          else if (dist(a.p1, b.p1) < tol) m = { ...a, p1: b.p0, mid: a.p1, sweep: a.sweep + b.sweep };
          else if (dist(a.p0, b.p0) < tol) m = { ...a, p0: b.p1, mid: a.p0, sweep: a.sweep + b.sweep };
          if (m && m.sweep < 2 * Math.PI + 0.4) {
            // an even split keeps `mid` honest for a half circle made of two quarters
            a = m;
            rest = rest.filter((x) => x !== b);
            again = true;
            break;
          }
        }
      }
      if (a.sweep > 2 * Math.PI - 0.35) d.circles.push({ c: a.c, r: a.r, filled: false, w: a.w, dash: a.dash, color: a.color });
      else keep.push({ ...a, mid: midOf(a) });
    }
  }
  // a coarse plot moves the two halves of a small circle a little apart
  const halves = new Map<number, Arc[]>();
  for (const a of keep) if (Math.abs(a.sweep - Math.PI) < 0.3) (halves.get(a.path) ?? halves.set(a.path, []).get(a.path)!).push(a);
  const whole = new Set<Arc>();
  for (const g of halves.values()) {
    if (g.length > 200) continue;
    for (const a of g) {
      if (whole.has(a)) continue;
      const near = (p: P, q: P) => dist(p, q) < 0.1 * a.r;
      const b = g.find(
        (q) =>
          q !== a &&
          !whole.has(q) &&
          Math.abs(q.r - a.r) < 0.05 * a.r &&
          dist(q.mid, a.mid) > 1.8 * a.r &&
          ((near(a.p0, q.p0) && near(a.p1, q.p1)) || (near(a.p0, q.p1) && near(a.p1, q.p0))),
      );
      if (!b) continue;
      whole.add(a).add(b);
      d.circles.push({ c: [(a.c[0] + b.c[0]) / 2, (a.c[1] + b.c[1]) / 2], r: a.r, filled: false, w: a.w, dash: a.dash, color: a.color });
    }
  }
  d.arcs = keep.filter((a) => !whole.has(a));
  sharpen(d, unit);
  d.circles = once(d.circles, (c) => [...c.c, c.r, c.filled ? 1 : 0]);
}

const hullOf = (pts: readonly P[]): P[] => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly P[]) => {
    const out: P[] = [];
    for (const q of list) {
      while (out.length > 1 && areaOf([out.at(-2)!, out.at(-1)!, q]) <= 1e-9) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half([...p].reverse())];
};

/**
 * A pen plotter fills an arrow or a dot with dozens of tiny strokes, and some files keep them.
 * Strokes drawn one after the other that cover more than their own outline become that shape.
 */
export function inkedShapes(d: Drawing, unit: number): void {
  const gone = new Set<Seg>();
  const done = (run: Seg[]) => {
    if (run.length < 12) return;
    const box = boxOf(run.flatMap((s) => [s.a, s.b]));
    const [wide, tall] = [box[2] - box[0], box[3] - box[1]];
    if (Math.max(wide, tall) < 0.2 * unit) return;
    const hull = hullOf(run.flatMap((s) => [s.a, s.b]));
    const area = Math.abs(areaOf(hull));
    if (hull.length < 3 || run.reduce((t, s) => t + dist(s.a, s.b) * s.w, 0) < 1.5 * area) return;
    const r = Math.sqrt(area / Math.PI);
    const c = mid(box);
    if (Math.max(wide, tall) < 1.15 * Math.min(wide, tall) && hull.every((p) => Math.abs(dist(p, c) - r) < 0.2 * r)) {
      d.circles.push({ c, r: r + run[0]!.w / 2, filled: true, w: run[0]!.w, dash: false, color: run[0]!.color });
    } else {
      const some = hull.length > 24 ? hull.filter((_, i) => i % Math.ceil(hull.length / 24) === 0) : hull;
      let best: P[] = [];
      let most = 0;
      for (let i = 0; i < some.length; i++)
        for (let j = i + 1; j < some.length; j++)
          for (let k = j + 1; k < some.length; k++) {
            const pts = [some[i]!, some[j]!, some[k]!];
            const a = Math.abs(areaOf(pts));
            if (a > most) [most, best] = [a, pts];
          }
      if (most < 0.78 * area) return;
      d.fills.push({ pts: best, box: boxOf(best), color: run[0]!.color });
    }
    run.forEach((s) => gone.add(s));
  };
  let run: Seg[] = [];
  let box: Box | undefined;
  for (const s of d.segs) {
    const b = boxOf([s.a, s.b]);
    const all = box && boxOf([[box[0], box[1]], [box[2], box[3]], s.a, s.b]); // prettier-ignore
    const tiny = !s.dash && dist(s.a, s.b) < 1.2 * unit;
    if (tiny && box && all && gap(box, b) < unit && Math.max(all[2] - all[0], all[3] - all[1]) < 3 * unit) {
      run.push(s);
      box = all;
    } else {
      done(run);
      run = tiny ? [s] : [];
      box = tiny ? b : undefined;
    }
  }
  done(run);
  if (gone.size) d.segs = d.segs.filter((s) => !gone.has(s));
}

const spot = (p: P) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
/** The side of a triangle, whichever way round it was drawn. */
const edge = (a: P, b: P) => [spot(a), spot(b)].sort().join('|');

/** A solid shape can be plotted as small triangles that are filled and also outlined. The outlines say nothing new, and read as lines they look like symbols. */
function unlinedFills(d: Drawing): void {
  const sides = new Map<string, number>();
  for (const f of d.fills) {
    if (f.pts.length !== 3) continue;
    f.pts.forEach((p, i) => {
      const q = f.pts[(i + 1) % 3]!;
      sides.set(edge(p, q), dist(p, q));
    });
  }
  // one triangle alone is an arrow, and its outline does no harm
  if (sides.size < 8) return;
  d.segs = d.segs.filter((s) => s.solid || s.w > 0.5 || !sides.has(edge(s.a, s.b)));
}

/**
 * A line with a width is often plotted as two slim triangles that share their long side. Back to
 * one line, before anything asks for lines.
 */
export function joinTriangles(d: Drawing): void {
  unlinedFills(d);
  const at = new Map<string, Fill>();
  const gone = new Set<Fill>();
  const add: Seg[] = [];
  if (d.fills.length < 2) return;
  const bins = new Bins<Fill>(40);
  for (const f of d.fills) bins.add(f.box, f);
  /** A solid area is cut into slim strips that lie against each other. Those are no lines. */
  const stacked = (f: Fill, twin: Fill) => {
    const k = f.box[2] - f.box[0] > f.box[3] - f.box[1] ? 0 : 1;
    const n = f.box[k + 2]! - f.box[k]!;
    const o = mid(f.box)[1 - k]!;
    const wid = f.box[3 - k]! - f.box[1 - k]!;
    return bins
      .near(grow(f.box, 0.05))
      .some((q) => q !== f && q !== twin && Math.abs(mid(q.box)[1 - k]! - o) > 0.4 * wid && Math.min(q.box[k + 2]!, f.box[k + 2]!) - Math.max(q.box[k]!, f.box[k]!) > 0.4 * n);
  };
  for (const f of d.fills) {
    if (f.pts.length !== 3) continue;
    const [a, b, c] = f.pts as [P, P, P];
    const edges = [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ] as [P, P, P][];
    for (const [p, q, r] of edges) {
      const key = edge(p, q);
      const twin = at.get(key);
      if (!twin || gone.has(twin)) {
        at.set(key, f);
        continue;
      }
      const s = twin.pts.find((x) => dist(x, p) > 0.05 && dist(x, q) > 0.05);
      if (!s || dist(r, s) < 0.05) continue;
      // the ends of a line that turns a corner are cut at a slant, so the area says how wide it is
      const [m0, m1] = dist(r, p) < dist(r, q) ? [half(r, p), half(s, q)] : [half(r, q), half(s, p)];
      const n = dist(m0, m1);
      const wid = (Math.abs(areaOf(f.pts)) + Math.abs(areaOf(twin.pts))) / Math.max(n, 1e-6);
      const ends = Math.min(dist(r, p), dist(r, q)) + Math.min(dist(s, p), dist(s, q));
      if (n < 4 * wid || wid > 14 || wid < 1e-3 || ends > 3.2 * wid || stacked(f, twin)) continue;
      gone.add(f).add(twin);
      add.push({ a: m0, b: m1, w: wid, dash: false, color: f.color, path: -1 - add.length, solid: true });
      break;
    }
  }
  if (!add.length) return;
  d.segs.push(...add);
  d.fills = d.fills.filter((f) => !gone.has(f));
}

/**
 * Some programs plot a solid shape as a fan of small triangles. Put them back together: a round
 * one is a dot, anything else is one shape.
 */
function joinFills(d: Drawing, unit: number): void {
  const small: Fill[] = [];
  const keep: Fill[] = [];
  // hatching inside a dot is a stack of short thin bars
  const bars: Fill[] = [];
  const isBar = (s: Seg) => s.solid && dist(s.a, s.b) < 2 * unit;
  for (const s of d.segs) if (isBar(s)) bars.push({ pts: [s.a, s.b], box: grow(boxOf([s.a, s.b]), s.w / 2), color: s.color });
  if (bars.length >= 4) {
    const bins = new Bins<number>(2 * unit);
    bars.forEach((b, i) => bins.add(b.box, i));
    const seen = new Set<number>();
    const taken = new Set<Fill>();
    bars.forEach((b, i) => {
      if (seen.has(i)) return;
      seen.add(i);
      const group = [i];
      for (let k = 0; k < group.length; k++)
        for (const j of bins.near(grow(bars[group[k]!]!.box, 0.05 * unit)))
          if (!seen.has(j)) {
            seen.add(j);
            group.push(j);
          }
      if (group.length < 4) return;
      const box = group.map((k) => bars[k]!.box).reduce(join);
      const [w, h] = [box[2] - box[0], box[3] - box[1]];
      group.forEach((k) => taken.add(bars[k]!));
      if (Math.max(w, h) < 2 * unit && Math.abs(w - h) < 0.3 * Math.max(w, h)) d.circles.push({ c: mid(box), r: (w + h) / 4, filled: true, w: 0, dash: false, color: b.color });
    });
    let n = 0;
    d.segs = d.segs.filter((s) => !isBar(s) || !taken.has(bars[n++]!));
  }
  for (const f of d.fills) (f.pts.length <= 5 && Math.max(f.box[2] - f.box[0], f.box[3] - f.box[1]) < 3 * unit ? small : keep).push(f);
  if (small.length < 3) return;
  const at = new Map<string, number>();
  const up = small.map((_, i) => i);
  const root = rootIn(up);
  small.forEach((f, i) => {
    for (const p of f.pts) {
      const k = `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
      const j = at.get(k);
      if (j === undefined) at.set(k, i);
      else up[root(i)] = root(j);
    }
  });
  const groups = new Map<number, Fill[]>();
  small.forEach((f, i) => {
    const g = groups.get(root(i));
    if (g) g.push(f);
    else groups.set(root(i), [f]);
  });
  for (const g of groups.values()) {
    if (g.length < 3) {
      keep.push(...g);
      continue;
    }
    const box = g.map((f) => f.box).reduce(join);
    const [w, h] = [box[2] - box[0], box[3] - box[1]];
    const r = (w + h) / 4;
    const c = mid(box);
    const area = g.reduce((t, f) => t + Math.abs(areaOf(f.pts)), 0);
    const round = Math.abs(w - h) < 0.2 * Math.max(w, h);
    const far = g.flatMap((f) => f.pts.map((p) => dist(p, c) / r));
    if (round && area > 0.7 * Math.PI * r * r && area < 1.1 * Math.PI * r * r) d.circles.push({ c, r, filled: true, w: 0, dash: false, color: g[0]!.color });
    // a band of triangles around a hole: a small one is a dot, a large one is a ring drawn with a wide pen
    else if (round && g.length >= 8 && Math.max(...far) < 1.15 && (r < 0.35 * unit || Math.min(...far) > 0.6))
      d.circles.push({ c, r, filled: r < 0.35 * unit, w: r * (1 - Math.min(...far)), dash: false, color: g[0]!.color });
    else
      keep.push({
        pts: [
          [box[0], box[1]],
          [box[2], box[1]],
          [box[2], box[3]],
          [box[0], box[3]],
        ],
        box,
        color: g[0]!.color,
      });
  }
  d.fills = keep;
}

/**
 * A box with rounded corners says the same as one with square corners, and one rule finds both. The
 * rounds are plotted as arcs, as a dozen short strokes or as dots, so the four sides decide.
 */
export function squareCorners(d: Drawing, unit: number): void {
  const flat = d.segs.filter((s) => !s.dash && Math.abs(s.a[1] - s.b[1]) < 0.03 * unit && Math.abs(s.a[0] - s.b[0]) > 0.5 * unit);
  const steep = d.segs.filter((s) => !s.dash && Math.abs(s.a[0] - s.b[0]) < 0.03 * unit && Math.abs(s.a[1] - s.b[1]) > 0.5 * unit);
  if (flat.length < 2 || steep.length < 2) return;
  const ends = { flat: new Bins<Seg>(4 * unit), steep: new Bins<Seg>(4 * unit) };
  for (const s of flat) ends.flat.add([...left(s), ...left(s)], s);
  for (const s of steep) ends.steep.add([...top(s), ...top(s)], s);
  const most = 1.5 * unit;
  const alike = (p: number, q: number) => p > 0.1 * unit && p < most && q > 0.1 * unit && q < most && Math.abs(p - q) < 0.2 * Math.max(p, q) + 0.04 * unit;
  const corners: Box[] = [];
  const used = new Set<Seg>();
  for (const t of flat) {
    if (used.has(t)) continue;
    const [l, r] = [left(t), right(t)];
    const near = (p: P, side: 1 | -1) =>
      ends.steep.near(grow([...p, ...p], most)).filter((s) => !used.has(s) && Math.abs(s.w - t.w) < 0.05 * unit && alike(side * (top(s)[0] - p[0]), top(s)[1] - p[1]));
    for (const a of near(l, -1)) {
      const b = near(r, 1).find((s) => Math.abs(top(s)[1] - top(a)[1]) < 0.06 * unit && Math.abs(foot(s)[1] - foot(a)[1]) < 0.06 * unit);
      if (!b) continue;
      const round = l[0] - a.a[0];
      const y = foot(a)[1] + (top(a)[1] - l[1]);
      const under = ends.flat
        .near(grow([l[0], y, l[0], y], 0.1 * unit))
        .find((s) => s !== t && !used.has(s) && Math.abs(left(s)[0] - l[0]) < 0.1 * unit && Math.abs(right(s)[0] - r[0]) < 0.1 * unit && Math.abs(s.a[1] - y) < 0.1 * unit);
      if (!under) continue;
      const box: Box = [a.a[0], t.a[1], b.a[0], under.a[1]];
      for (const [x, x1] of [
        [box[0], box[0] + round],
        [box[2] - round, box[2]],
      ] as [number, number][])
        for (const [z, z1] of [
          [box[1], box[1] + round],
          [box[3] - round, box[3]],
        ] as [number, number][])
          corners.push(grow([x, z, x1, z1], 0.06 * unit));
      [t.a, t.b, under.a, under.b] = [
        [box[0], box[1]],
        [box[2], box[1]],
        [box[0], box[3]],
        [box[2], box[3]],
      ];
      [a.a, a.b, b.a, b.b] = [
        [box[0], box[1]],
        [box[0], box[3]],
        [box[2], box[1]],
        [box[2], box[3]],
      ];
      for (const s of [t, a, b, under]) used.add(s);
      break;
    }
  }
  if (!corners.length) return;
  const zones = new Bins<Box>(4 * unit);
  for (const c of corners) zones.add(c, c);
  const at = (b: Box) => zones.near(b).some((c) => within(b, c));
  d.segs = d.segs.filter((s) => used.has(s) || !at(boxOf([s.a, s.b])));
  d.arcs = d.arcs.filter((a) => !at(boxOf([a.p0, a.mid, a.p1])));
  d.circles = d.circles.filter((c) => c.r > 0.15 * unit || !at([...c.c, ...c.c]));
}

/**
 * A conduit in a riser diagram turns with a rounded corner. The quarter round goes, and the two
 * straight pieces run on to the point where they meet. Without it the wire falls into two halves
 * that each end in nothing.
 */
export function squareTurns(d: Drawing, unit: number, tick: () => void): void {
  const quarter = d.arcs.filter((a) => a.r > 0.08 * unit && a.r < 6 * unit && Math.abs(a.sweep - Math.PI / 2) < 0.12);
  if (!quarter.length) return;
  const t = 0.12 * unit;
  const bins = new Bins<Seg>(4 * unit);
  const add = (s: Seg) => [s.a, s.b].forEach((p) => bins.add([...p, ...p], s));
  d.segs.forEach(add);
  const gone = new Set<Arc>();
  for (const a of quarter) {
    tick();
    // the quarter must run from level to upright: its centre stands square to both of its ends
    const flatAt = (p: P) => Math.abs(p[0] - a.c[0]) < 0.12 * a.r + 0.02 * unit;
    const steepAt = (p: P) => Math.abs(p[1] - a.c[1]) < 0.12 * a.r + 0.02 * unit;
    const [p, q] = flatAt(a.p0) && steepAt(a.p1) ? [a.p0, a.p1] : flatAt(a.p1) && steepAt(a.p0) ? [a.p1, a.p0] : [null, null];
    if (!p || !q) continue;
    const corner: P = [q[0], p[1]];
    // each piece comes from the far side, away from the corner, and is the only one that ends there
    const piece = (at: P, k: 0 | 1) => {
      const way = Math.sign(at[k] - corner[k]);
      const own = new Set(
        bins.near(grow([...at, ...at], t)).filter((s) => {
          const [near, far] = dist(s.a, at) < dist(s.b, at) ? [s.a, s.b] : [s.b, s.a];
          return dist(near, at) < t && Math.abs(s.a[1 - k]! - s.b[1 - k]!) < 0.05 * unit && (far[k] - at[k]) * way > 0.3 * unit && s.dash === a.dash;
        }),
      );
      return own.size === 1 ? [...own][0]! : null;
    };
    const [level, upright] = [piece(p, 0), piece(q, 1)];
    if (!level || !upright) continue;
    const to: P = [(upright.a[0] + upright.b[0]) / 2, (level.a[1] + level.b[1]) / 2];
    for (const [s, at] of [
      [level, p],
      [upright, q],
    ] as [Seg, P][])
      if (dist(s.a, at) < dist(s.b, at)) s.a = [...to];
      else s.b = [...to];
    add(level);
    add(upright);
    gone.add(a);
  }
  if (gone.size) d.arcs = d.arcs.filter((a) => !gone.has(a));
}
const left = (s: Seg): P => (s.a[0] < s.b[0] ? s.a : s.b);
const right = (s: Seg): P => (s.a[0] < s.b[0] ? s.b : s.a);
const top = (s: Seg): P => (s.a[1] < s.b[1] ? s.a : s.b);
const foot = (s: Seg): P => (s.a[1] < s.b[1] ? s.b : s.a);

const areaOf = (p: P[]) => p.reduce((t, a, i) => t + a[0] * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * a[1], 0) / 2;

/** A drawing program can round the tip of a small arrow or chevron. Its two strokes meet again. */
function sharpen(d: Drawing, unit: number): void {
  const tiny = d.arcs.filter((a) => !a.dash && a.r < 0.2 * unit && a.sweep < 2.6);
  if (!tiny.length) return;
  const bins = new Bins<Seg>(2 * unit);
  for (const s of d.segs) if (!s.dash && dist(s.a, s.b) < 4 * unit) bins.add(boxOf([s.a, s.b]), s);
  const gone = new Set<Arc>();
  const slant = (s: Seg) => Math.min(Math.abs(s.a[0] - s.b[0]), Math.abs(s.a[1] - s.b[1])) > 0.2 * dist(s.a, s.b);
  for (const a of tiny) {
    const t = 0.04 * unit;
    const at = (p: P) => bins.near(grow([...p, ...p], t)).filter((s) => slant(s) && Math.min(dist(s.a, p), dist(s.b, p)) < t);
    const [l, r] = [at(a.p0), at(a.p1)];
    if (l.length !== 1 || r.length !== 1 || l[0] === r[0]) continue;
    const [s, q] = [l[0]!, r[0]!];
    const [dx, dy, ex, ey] = [s.b[0] - s.a[0], s.b[1] - s.a[1], q.b[0] - q.a[0], q.b[1] - q.a[1]];
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-6) continue;
    const k = ((q.a[0] - s.a[0]) * ey - (q.a[1] - s.a[1]) * ex) / cross;
    const tip: P = [s.a[0] + k * dx, s.a[1] + k * dy];
    if (dist(tip, a.mid) > 0.3 * unit) continue;
    for (const [x, p] of [
      [s, a.p0],
      [q, a.p1],
    ] as [Seg, P][])
      if (dist(x.a, p) < dist(x.b, p)) x.a = tip;
      else x.b = tip;
    gone.add(a);
  }
  if (gone.size) d.arcs = d.arcs.filter((a) => !gone.has(a));
}

/** The middle of an arc, on the side that `mid` already points to. */
function midOf(a: Arc): P {
  const m = half(a.p0, a.p1);
  const chord = dist(a.p0, a.p1);
  let ux = m[0] - a.c[0],
    uy = m[1] - a.c[1];
  const l = Math.hypot(ux, uy);
  // near a half circle the centre is too close to the chord to tell the side
  if (l < 0.12 * a.r || l < 1e-6) {
    ux = -(a.p1[1] - a.p0[1]) / (chord || 1);
    uy = (a.p1[0] - a.p0[0]) / (chord || 1);
    if (ux * (a.mid[0] - a.c[0]) + uy * (a.mid[1] - a.c[1]) < 0) {
      ux = -ux;
      uy = -uy;
    }
  } else {
    ux /= l;
    uy /= l;
    if (a.sweep > Math.PI + 0.02) {
      ux = -ux;
      uy = -uy;
    }
  }
  return [a.c[0] + ux * a.r, a.c[1] + uy * a.r];
}

/** Boxes in square bins, so that a query looks only at what is near. */
export class Bins<T> {
  private readonly map = new Map<number, number[]>();
  private readonly items: { box: Box; v: T }[] = [];
  private readonly size: number;
  private readonly big: number[] = [];
  private mark: Uint32Array = new Uint32Array(64);
  private tick = 0;
  private work = 0;
  constructor(size: number) {
    this.size = Math.max(size, 0.5);
  }
  private span(b: Box): [number, number, number, number] {
    const s = this.size;
    return [Math.floor(b[0] / s), Math.floor(b[1] / s), Math.floor(b[2] / s), Math.floor(b[3] / s)];
  }
  add(box: Box, v: T): void {
    const i = this.items.push({ box, v }) - 1;
    const [x0, y0, x1, y1] = this.span(box);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400 || !Number.isFinite(x0 + x1 + y0 + y1)) {
      this.big.push(i);
      return;
    }
    this.work += (x1 - x0 + 1) * (y1 - y0 + 1);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const k = y * 100_003 + x;
        const l = this.map.get(k);
        if (l) l.push(i);
        else this.map.set(k, [i]);
      }
  }
  near(b: Box): T[] {
    if (this.mark.length < this.items.length) this.mark = new Uint32Array(this.items.length * 2);
    this.tick++;
    const out: T[] = [];
    const see = (i: number) => {
      this.work++;
      if (this.mark[i] === this.tick) return;
      this.mark[i] = this.tick;
      const it = this.items[i]!;
      if (hits(it.box, b)) out.push(it.v);
    };
    this.big.forEach(see);
    const [x0, y0, x1, y1] = this.span(b);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.items.length) this.items.forEach((_, i) => see(i));
    else for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.map.get(y * 100_003 + x)?.forEach(see);
    if (this.work > LIMITS.compares)
      throw new ImportError('too-large', 'Too many lines lie on top of each other on this page. Turn off hatches and backgrounds in the CAD program and plot the one-line again.');
    return out;
  }
}
