/**
 * Reads letters that were plotted as pen strokes. CAD programs with a stroke font put lines on
 * the page and no words. The letters are plain, so each one is compared with a small set of
 * shapes. What does not look like a row of letters stays a drawing.
 */
import { Bins, dist, grow, hits, join, type Box, type Drawing, type P, type Text } from '../drawing';

/** Corner points on a grid 4 wide and 6 tall, y down. A blank starts a new stroke. */
const SHAPES: [string, string][] = [
  ['A', '06,20,46 14,34'],
  ['B', '00,06,36,45,44,33,03 00,30,41,42,33'],
  ['C', '41,30,10,01,05,16,36,45'],
  ['D', '00,06,26,44,42,20,00'],
  ['D', '00,06,36,45,41,30,00'],
  ['E', '40,00,06,46 03,33'],
  ['F', '40,00,06 03,33'],
  ['G', '41,30,10,01,05,16,36,45,43,23'],
  ['H', '00,06 40,46 03,43'],
  ['J', '40,45,36,16,05,04'],
  ['K', '00,06 40,04 23,46'],
  ['K', '00,06 40,03,46'],
  ['L', '00,06,46'],
  ['M', '06,00,26,40,46'],
  ['M', '06,00,23,40,46'],
  ['N', '06,00,46,40'],
  ['O', '10,30,41,45,36,16,05,01,10'],
  ['O', '20,42,44,26,04,02,20'],
  ['P', '06,00,30,41,42,33,03'],
  ['Q', '10,30,41,45,36,16,05,01,10 24,46'],
  ['R', '06,00,30,41,42,33,03 23,46'],
  ['S', '41,30,10,01,02,13,33,44,45,36,16,05'],
  ['T', '00,40 20,26'],
  ['U', '00,05,16,36,45,40'],
  ['V', '00,26,40'],
  ['W', '00,16,20,36,40'],
  ['W', '00,16,22,36,40'],
  ['X', '00,46 40,06'],
  ['Y', '00,23,40 23,26'],
  ['Z', '00,40,06,46'],
  ['2', '01,10,30,41,42,06,46'],
  ['3', '01,10,30,41,42,33,13 33,44,45,36,16,05'],
  ['3', '00,40,23,33,44,45,36,16,05'],
  ['4', '30,04,44 30,36'],
  ['5', '40,00,03,12,32,43,45,36,16,05'],
  ['6', '41,30,10,01,05,16,36,45,44,33,13,04'],
  ['7', '00,40,16'],
  ['8', '10,30,41,42,33,13,02,01,10 13,04,05,16,36,45,44,33'],
  ['9', '05,16,36,45,41,30,10,01,02,13,33,42'],
  ['#', '10,06 40,36 02,42 04,44'],
  ['&', '46,02,01,10,20,31,04,05,16,26,43'],
  ['%', '40,06 00,10,11,01,00 35,45,46,36,35'],
];

interface Dot {
  x: number;
  y: number;
  /** direction of the stroke */
  a: number;
}
interface Shape {
  c: string;
  dots: Dot[];
  long: number;
}
const N = 28;

/** Even dots along strokes that are already scaled to a box one wide and one tall. */
function dotsOf(strokes: P[][], sx: number, sy: number): { dots: Dot[]; long: number } {
  let long = 0;
  for (const s of strokes) for (let i = 1; i < s.length; i++) long += Math.hypot((s[i]![0] - s[i - 1]![0]) * sx, (s[i]![1] - s[i - 1]![1]) * sy);
  const step = long / N || 1;
  const dots: Dot[] = [];
  let left = step / 2;
  for (const s of strokes)
    for (let i = 1; i < s.length; i++) {
      const [x0, y0] = [s[i - 1]![0] * sx, s[i - 1]![1] * sy];
      const [x1, y1] = [s[i]![0] * sx, s[i]![1] * sy];
      const l = Math.hypot(x1 - x0, y1 - y0);
      let t = left;
      while (t <= l) {
        dots.push({ x: x0 + ((x1 - x0) * t) / l, y: y0 + ((y1 - y0) * t) / l, a: Math.atan2(y1 - y0, x1 - x0) });
        t += step;
      }
      left = t - l;
    }
  return { dots, long };
}

const WIDE = 0.62;
const LIBRARY: Shape[] = SHAPES.map(([c, s]) => {
  const strokes = s.split(' ').map((k) => k.split(',').map((p): P => [Number(p[0]) / 4, Number(p[1]) / 6]));
  return { c, ...dotsOf(strokes, WIDE, 1) };
});

const oneWay = (a: readonly Dot[], b: readonly Dot[]): number => {
  let sum = 0;
  for (const p of a) {
    let best = Infinity;
    for (const q of b) {
      const d = Math.hypot(p.x - q.x, p.y - q.y) + 0.13 * Math.abs(Math.sin(p.a - q.a));
      if (d < best) best = d;
    }
    sum += best;
  }
  return sum / a.length;
};

interface Glyph {
  box: Box;
  strokes: P[][];
  ids: number[];
}
interface Guess {
  c: string;
  off: number;
}

/** The letter that a set of strokes looks like. Strokes are upright here; the caller turns the page. */
function guess(g: Glyph, tall: number): Guess {
  const w = g.box[2] - g.box[0],
    h = g.box[3] - g.box[1];
  const y0 = g.box[1];
  const only = g.strokes.length === 1 && g.strokes[0]!.length === 2 ? g.strokes[0]! : null;
  if (h > 0.8 * tall && w < 0.14 * tall) return { c: '1', off: 0.03 };
  if (only) {
    const [p, q] = only as [P, P];
    const slant = (q[0] - p[0]) * (q[1] - p[1]);
    if (h > 0.8 * tall && slant < 0) return { c: '/', off: 0.03 };
    if (w > 0.2 * tall && h < 0.08 * tall) return { c: '-', off: 0.03 };
  }
  // the flag of a one
  if (h > 0.8 * tall && w < 0.42 * tall && w > 0.1 * tall) {
    const right = g.box[2];
    const stem = g.strokes
      .flatMap((s) => s.slice(1).map((p, i) => [s[i]!, p] as const))
      .find(([a, b]) => Math.abs(a[0] - b[0]) < 0.05 * tall && Math.abs(a[1] - b[1]) > 0.75 * tall);
    if (stem) {
      const x = stem[0][0];
      const rest = g.strokes.flat().filter((p) => Math.abs(p[0] - x) > 0.05 * tall);
      if (rest.length && x > right - 0.08 * tall && rest.every((p) => p[1] < y0 + 0.4 * tall)) return { c: '1', off: 0.05 };
      const foot = rest.filter((p) => p[1] > y0 + 0.9 * tall).length;
      if (rest.length && rest.every((p) => p[1] < y0 + 0.4 * tall || p[1] > y0 + 0.9 * tall) && foot >= 2) return { c: '1', off: 0.05 };
    }
    // brackets
    const xs = (y: number) =>
      g.strokes
        .flat()
        .filter((p) => Math.abs(p[1] - y) < 0.2 * tall)
        .map((p) => p[0]);
    const mean = (q: number[]) => q.reduce((a, b) => a + b, 0) / (q.length || 1);
    if (g.strokes.length === 1 && w < 0.35 * tall) {
      const [t, m, b] = [mean(xs(y0)), mean(xs(y0 + h / 2)), mean(xs(y0 + h))];
      if (m < t - 0.08 * tall && m < b - 0.08 * tall) return { c: '(', off: 0.05 };
      if (m > t + 0.08 * tall && m > b + 0.08 * tall) return { c: ')', off: 0.05 };
    }
  }
  if (h < 0.3 * tall && w < 0.3 * tall) return { c: '.', off: 0.05 };
  if (h < 0.75 * tall || w < 0.25 * tall || w > 1.25 * tall) return { c: '', off: 1 };
  const scaled = g.strokes.map((s) => s.map((p): P => [(p[0] - g.box[0]) / w, (p[1] - y0) / h]));
  const { dots, long } = dotsOf(scaled, WIDE, 1);
  if (dots.length < N / 2) return { c: '', off: 1 };
  let best: Guess = { c: '', off: 1 };
  for (const s of LIBRARY) {
    if (Math.abs(s.long - long) > 0.32 * Math.max(s.long, long)) continue;
    const a = oneWay(dots, s.dots);
    if (a > best.off) continue;
    const off = (a + oneWay(s.dots, dots)) / 2;
    if (off < best.off) best = { c: s.c, off };
  }
  return best;
}

const turn = (p: P): P => [-p[1], p[0]];
const back = (b: Box): Box => [b[1], -b[2], b[3], -b[0]];

/** Find the words, take their strokes off the drawing, and return them as text. */
export function readStrokes(d: Drawing, tick: () => void): Text[] {
  const out: Text[] = [];
  const most = Math.min(d.w, d.h) / 28;
  // ---- short strokes that hang together
  type Piece = { pts: P[]; box: Box; from: 'seg' | 'arc' | 'circle'; i: number };
  const pieces: Piece[] = [];
  const add = (pts: P[], from: Piece['from'], i: number) => {
    let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of pts) box = [Math.min(box[0], p[0]), Math.min(box[1], p[1]), Math.max(box[2], p[0]), Math.max(box[3], p[1])];
    if (Math.max(box[2] - box[0], box[3] - box[1]) <= most) pieces.push({ pts, box, from, i });
  };
  const round = (c: P, r: number, a: number, sweep: number): P[] =>
    Array.from({ length: 9 }, (_, k): P => [c[0] + r * Math.cos(a + (sweep * k) / 8), c[1] + r * Math.sin(a + (sweep * k) / 8)]);
  const long: Box[] = [];
  d.segs.forEach((s, i) => {
    if (dist(s.a, s.b) > most) long.push([Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[0], s.b[0]), Math.max(s.a[1], s.b[1])]);
    else if (!s.dash && !s.solid) add([s.a, s.b], 'seg', i);
  });
  d.arcs.forEach((a, i) => {
    const a0 = Math.atan2(a.p0[1] - a.c[1], a.p0[0] - a.c[0]);
    const am = Math.atan2(a.mid[1] - a.c[1], a.mid[0] - a.c[0]);
    const ccw = (((am - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) < a.sweep * 0.75;
    if (!a.dash) add(round(a.c, a.r, a0, ccw ? a.sweep : -a.sweep), 'arc', i);
  });
  d.circles.forEach((c, i) => !c.filled && add(round(c.c, c.r, 0, 2 * Math.PI), 'circle', i));
  if (pieces.length < 40) return out;

  const up = pieces.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (up[r] !== r) r = up[r]!;
    while (up[i] !== r) [up[i], i] = [r, up[i]!];
    return r;
  };
  const bins = new Bins<number>(most / 2);
  pieces.forEach((p, i) => bins.add(p.box, i));
  const near = (p: P, s: P[], t: number): boolean => {
    for (let k = 1; k < s.length; k++) {
      const [a, b] = [s[k - 1]!, s[k]!];
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      const f = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
      if (Math.hypot(p[0] - a[0] - f * (b[0] - a[0]), p[1] - a[1] - f * (b[1] - a[1])) < t) return true;
    }
    return false;
  };
  const t = Math.max(0.12, most * 0.008);
  pieces.forEach((p, i) => {
    tick();
    for (const j of bins.near(grow(p.box, t))) {
      if (j <= i || root(j) === root(i)) continue;
      const q = pieces[j]!;
      const cross = p.pts.length === 2 && q.pts.length === 2 && crosses(p.pts as [P, P], q.pts as [P, P]);
      if (cross || [p.pts[0]!, p.pts[p.pts.length - 1]!].some((e) => near(e, q.pts, t)) || [q.pts[0]!, q.pts[q.pts.length - 1]!].some((e) => near(e, p.pts, t)))
        up[root(i)] = root(j);
    }
  });
  const lb = new Bins<Box>(most * 3);
  long.forEach((b) => lb.add(b, b));
  const byRoot = new Map<number, number[]>();
  pieces.forEach((_, i) => {
    const r = root(i);
    const g = byRoot.get(r);
    if (g) g.push(i);
    else byRoot.set(r, [i]);
  });
  const glyphs: Glyph[] = [];
  for (const ids of byRoot.values()) {
    const box = ids.map((i) => pieces[i]!.box).reduce(join);
    if (ids.length > 40 || Math.max(box[2] - box[0], box[3] - box[1]) > most) continue;
    // a letter touches nothing else
    const own = ids.map((i) => pieces[i]!);
    if (lb.near(grow(box, t)).some((b) => touches(b, own, t))) continue;
    glyphs.push({ box, strokes: ids.map((i) => pieces[i]!.pts), ids });
  }

  const taken = new Set<number>();
  for (const rot of [0, 90] as const) {
    const set = glyphs
      .map((g, k) => ({ g, k }))
      .filter(({ k }) => !taken.has(k))
      .map(({ g, k }) => {
        if (!rot) return { k, ...g };
        // turn the page so that text that reads upwards lies flat
        const strokes = g.strokes.map((s) => s.map(turn));
        const xs = strokes.flat().map((p) => p[0]),
          ys = strokes.flat().map((p) => p[1]);
        return { k, ids: g.ids, strokes, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as Box };
      });
    const gb = new Bins<number>(most);
    set.forEach((g, i) => gb.add(g.box, i));
    const used = new Set<number>();
    // a row that turns out to be no words is tried again from its next letter
    const known = new Map<string, Guess>();
    const guessed = (j: number, tall: number): Guess => {
      const key = `${j}|${tall.toFixed(3)}`;
      let g = known.get(key);
      if (!g) {
        tick();
        known.set(key, (g = guess(set[j]!, tall)));
      }
      return g;
    };
    const order = set.map((_, i) => i).sort((a, b) => set[a]!.box[0] - set[b]!.box[0]);
    for (const i of order) {
      tick();
      if (used.has(i)) continue;
      const h0 = set[i]!.box[3] - set[i]!.box[1];
      if (h0 < 1.2) continue;
      // grow a row to the right from a letter of full height
      const [top, foot] = [set[i]!.box[1], set[i]!.box[3]];
      const row = [i];
      let right = set[i]!.box[2];
      for (;;) {
        const cand = gb
          .near([right - 0.1 * h0, top - 0.35 * h0, right + 1.3 * h0, foot + 0.35 * h0])
          .filter((j) => !used.has(j) && !row.includes(j) && set[j]!.box[0] >= right - 0.12 * h0 && set[j]!.box[1] > top - 0.32 * h0 && set[j]!.box[3] < foot + 0.32 * h0)
          .sort((a, b) => set[a]!.box[0] - set[b]!.box[0])[0];
        if (cand === undefined || row.length > 200) break;
        row.push(cand);
        right = Math.max(right, set[cand]!.box[2]);
      }
      const full = row.filter((j) => set[j]!.box[3] - set[j]!.box[1] > 0.85 * h0);
      const read = row.map((j) => ({ j, ...guessed(j, h0), box: set[j]!.box }));
      // marks at the end that are not letters do not belong to the row
      while (read.length && read[read.length - 1]!.off > 0.12) read.pop();
      const good = read.filter((g) => g.off < 0.1);
      const letters = good.filter((g) => /[A-Z0-9]/.test(g.c));
      const plain = letters.every((g) => /[VXOI1LTCUJH0-]/.test(g.c));
      const alike = new Set(letters.map((g) => g.c)).size === 1;
      if (
        letters.length < 2 ||
        good.length < 0.75 * read.length ||
        full.length < 2 ||
        letters.length < 0.5 * read.length ||
        (plain && letters.length < 4) ||
        (alike && !(letters.length < 4 && /[02-9]/.test(letters[0]!.c)))
      )
        continue;
      let s = '';
      read.forEach((g, n) => {
        const gapTo = n ? g.box[0] - read[n - 1]!.box[2] : 0;
        s += (n && gapTo > 0.62 * h0 ? ' ' : '') + (g.off < 0.14 ? g.c : '?');
      });
      read.forEach((g) => {
        used.add(g.j);
        taken.add(set[g.j]!.k);
      });
      const box = read.map((g) => g.box).reduce(join);
      out.push({ s: settle(s), rot, h: h0, box: rot ? back(box) : box, drawn: true });
    }
  }
  if (out.length < 6) return [];

  // ---- a single letter inside a small ring or box: G, M, J, 1
  const hs = out.map((x) => x.h).sort((a, b) => a - b);
  const usual = hs[Math.floor(hs.length / 2)]!;
  glyphs.forEach((g, k) => {
    if (taken.has(k)) return;
    const h = g.box[3] - g.box[1];
    if (h < 0.7 * usual || h > 1.8 * usual) return;
    tick();
    const x = guess(g, h);
    if (x.off > 0.075 || !/[A-Z0-9]/.test(x.c)) return;
    const c: P = [(g.box[0] + g.box[2]) / 2, (g.box[1] + g.box[3]) / 2];
    const ring = d.circles.some((q) => !q.filled && dist(q.c, c) < 0.5 * q.r && q.r > 0.6 * h && q.r < 3 * h);
    const frame =
      !ring &&
      [0, 1].every((o) =>
        [-1, 1].every((side) =>
          d.segs.some(
            (s) =>
              Math.abs(s.a[o]! - s.b[o]!) < 0.05 * h &&
              (s.a[o]! - c[o]!) * side > 0.5 * h &&
              (s.a[o]! - c[o]!) * side < 2.5 * h &&
              Math.min(s.a[1 - o]!, s.b[1 - o]!) < c[1 - o]! &&
              Math.max(s.a[1 - o]!, s.b[1 - o]!) > c[1 - o]!,
          ),
        ),
      );
    if (!ring && !frame) return;
    taken.add(k);
    out.push({ s: x.c, rot: 0, h, box: g.box, drawn: true });
  });

  const gone = { seg: new Set<number>(), arc: new Set<number>(), circle: new Set<number>() };
  for (const k of taken) for (const i of glyphs[k]!.ids) gone[pieces[i]!.from].add(pieces[i]!.i);
  d.segs = d.segs.filter((_, i) => !gone.seg.has(i));
  d.arcs = d.arcs.filter((_, i) => !gone.arc.has(i));
  d.circles = d.circles.filter((_, i) => !gone.circle.has(i));
  return out;
}

function crosses(a: [P, P], b: [P, P]): boolean {
  const side = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a[0], a[1], b[0]) * side(a[0], a[1], b[1]) < 0 && side(b[0], b[1], a[0]) * side(b[0], b[1], a[1]) < 0;
}

/** Does a long level or upright line touch one of these strokes? */
function touches(line: Box, parts: readonly { pts: P[] }[], t: number): boolean {
  const slim = line[2] - line[0] < 0.5 || line[3] - line[1] < 0.5;
  if (!slim) return false;
  const b = grow(line, t);
  return parts.some((p) =>
    p.pts.some(
      (q, i) =>
        (q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3]) ||
        (i > 0 &&
          hits([Math.min(q[0], p.pts[i - 1]![0]), Math.min(q[1], p.pts[i - 1]![1]), Math.max(q[0], p.pts[i - 1]![0]), Math.max(q[1], p.pts[i - 1]![1])], line) &&
          p.pts.length === 2),
    ),
  );
}

/** Zero or O, one or I, six or G: the neighbors decide. */
function settle(s: string): string {
  const swap = (w: string): string => {
    // sizes: 60A read as GOA
    if (/^[0-9GOBS]{2,4}(A|AF|AT|AS)$/.test(w) && !/^(GAS|BOA)/.test(w))
      return w.replace(/^[0-9GOBS]+/, (q) => q.replace(/G/g, '6').replace(/O/g, '0').replace(/B/g, '8').replace(/S/g, '5'));
    if (w === 'GF1') return 'GFI';
    const digits = (w.match(/[2-9]/g) ?? []).length;
    const abc = (x: string | undefined) => !!x && /[A-NP-Z]/.test(x);
    const num = (x: string | undefined) => !!x && /[0-9]/.test(x);
    const letters = [...w].filter(abc).length;
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const c = w[i]!;
      if (c === 'O') out += num(out[i - 1]) || (num(w[i + 1]) && !abc(w[i - 1])) || (!letters && /[1-9]/.test(w)) ? '0' : 'O';
      else if (c === '1') out += !digits && letters && (abc(w[i + 1]) || w[i + 1] === 'O') && !num(out[i - 1]) ? 'I' : '1';
      else out += c;
    }
    return out;
  };
  return s
    .replace(/(\d)[.,]OOO/g, '$1,000')
    .replace(/A\.[1I]\.C/g, 'A.I.C')
    .split(/([ /.,()-])/)
    .map((w) => (w.length > 1 ? swap(w) : w))
    .join('');
}
