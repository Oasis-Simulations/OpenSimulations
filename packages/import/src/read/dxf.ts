/**
 * Reads a DXF, ASCII or binary, into the same plain geometry that a PDF page gives. Blocks with
 * a known name or attributes become symbols; every other block is taken apart.
 *
 * Nothing outside the file is opened: xrefs, images and fonts that it names are left alone.
 */
import { Budget, ImportError, LIMITS, plain } from '../limits';
import { boxOf, emptyDrawing, grow, join, mul, scaleOf, Sink, type Box, type Drawing, type Ink, type M, type P, type Step, type Text } from '../drawing';
import { blockKind } from '../find/shapes';
import { breakRows, lettersWidth } from '../letters';
import { cadText } from './cad-text';

interface Ent {
  t: string;
  c: number[];
  v: string[];
  /** ATTRIB of an INSERT, VERTEX of a POLYLINE */
  kids?: Ent[];
}
interface Block {
  base: P;
  ents: Ent[];
}
interface Layer {
  shown: boolean;
  dash: boolean;
  color: number;
  w: number;
}
const on = (m: M, p: P): P => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];

const str = (e: Ent, c: number, or = ''): string => {
  const i = e.c.indexOf(c);
  return i < 0 ? or : e.v[i]!;
};
const val = (e: Ent, c: number, or = 0): number => {
  const i = e.c.indexOf(c);
  if (i < 0) return or;
  const x = Number(e.v[i]);
  return Number.isFinite(x) && Math.abs(x) < 1e12 ? x : or;
};
const at = (e: Ent, n = 0): P => [val(e, 10 + n), val(e, 20 + n)];

// ------------------------------------------------------------------ groups

function* asciiGroups(s: string): Generator<[number, string]> {
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0;
  const line = (): string | null => {
    if (i >= s.length) return null;
    let j = s.indexOf('\n', i);
    if (j < 0) j = s.length;
    const out = s.slice(i, s.charCodeAt(j - 1) === 13 ? j - 1 : j);
    i = j + 1;
    return out;
  };
  for (;;) {
    const a = line();
    if (a === null) return;
    const b = line();
    if (b === null) return;
    const code = Number.parseInt(a, 10);
    if (!Number.isFinite(code)) throw new ImportError('broken', 'This DXF is damaged: a group code is not a number. Export it again as an ASCII DXF.');
    yield [code, b];
  }
}

const SENTINEL = 'AutoCAD Binary DXF\r\n\x1a\0';
function* binaryGroups(b: Uint8Array): Generator<[number, string]> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // R12 writes codes in one byte; later versions in two, so the second byte of the first code is 0
  const wide = b[SENTINEL.length + 1] === 0;
  let i = SENTINEL.length;
  const dec = new TextDecoder('windows-1252');
  while (i + 3 < b.length) {
    let code: number;
    if (wide) {
      code = v.getInt16(i, true);
      i += 2;
    } else {
      code = b[i++]!;
      if (code === 255) {
        code = v.getInt16(i, true);
        i += 2;
      }
    }
    const real = (code >= 10 && code < 60) || (code >= 110 && code < 150) || (code >= 210 && code < 240) || (code >= 460 && code < 470) || (code >= 1010 && code < 1060);
    const short =
      (code >= 60 && code < 80) ||
      (code >= 170 && code < 180) ||
      (code >= 270 && code < 290) ||
      (code >= 370 && code < 390) ||
      (code >= 400 && code < 410) ||
      (code >= 1060 && code < 1071);
    const long = (code >= 90 && code < 100) || (code >= 420 && code < 430) || (code >= 440 && code < 460) || code === 1071;
    const size = real || (code >= 160 && code < 170) ? 8 : short ? 2 : long ? 4 : code >= 290 && code < 300 ? 1 : 0;
    if (i + size > b.length) return;
    if (real) yield [code, String(v.getFloat64(i, true))];
    else if (size === 8) yield [code, '0'];
    else if (size === 2) yield [code, String(v.getInt16(i, true))];
    else if (size === 4) yield [code, String(v.getInt32(i, true))];
    else if (size === 1) yield [code, String(b[i])];
    else if ((code >= 310 && code < 320) || code === 1004) {
      i += 1 + b[i]!;
      yield [code, ''];
      continue;
    } else {
      let j = i;
      while (j < b.length && b[j] !== 0) j++;
      yield [code, dec.decode(b.subarray(i, j))];
      i = j + 1;
      continue;
    }
    i += size;
  }
}

// ------------------------------------------------------------------ the file

interface File {
  blocks: Map<string, Block>;
  layers: Map<string, Layer>;
  dashed: Set<string>;
  model: Ent[];
  paper: Ent[];
}

function parse(groups: Generator<[number, string]>, budget: Budget): File {
  const f: File = { blocks: new Map(), layers: new Map(), dashed: new Set(), model: [], paper: [] };
  let section = '';
  let table = '';
  let block: Block | null = null;
  let blockName = '';
  let cur: Ent | null = null;
  let owner: Ent | null = null;
  let count = 0;
  let ents = 0;

  const done = (e: Ent) => {
    if (section === 'TABLES') {
      if (e.t === 'LTYPE' && e.c.some((c, i) => c === 49 && Number(e.v[i]) < 0)) f.dashed.add(str(e, 2).toUpperCase());
      if (e.t === 'LAYER') {
        const color = val(e, 62, 7);
        const lw = val(e, 370, -3);
        f.layers.set(str(e, 2).toUpperCase(), {
          shown: color >= 0 && !(val(e, 70) & 1) && val(e, 290, 1) !== 0,
          dash: f.dashed.has(str(e, 6).toUpperCase()),
          color: Math.abs(color),
          w: lw > 0 ? lw / 100 : 0,
        });
      }
      return;
    }
    if (section === 'BLOCKS' && e.t === 'BLOCK') {
      blockName = str(e, 2).toUpperCase();
      block = { base: at(e), ents: [] };
      f.blocks.set(blockName, block);
      return;
    }
    if (e.t === 'ENDBLK') {
      block = null;
      return;
    }
    if (section !== 'BLOCKS' && section !== 'ENTITIES') return;
    if (e.t === 'SEQEND') {
      owner = null;
      return;
    }
    if (owner && ((owner.t === 'INSERT' && e.t === 'ATTRIB') || (owner.t === 'POLYLINE' && e.t === 'VERTEX'))) {
      (owner.kids ??= []).push(e);
      return;
    }
    owner = (e.t === 'INSERT' && val(e, 66) === 1) || e.t === 'POLYLINE' ? e : null;
    if (section === 'BLOCKS') block?.ents.push(e);
    else (val(e, 67) === 1 ? f.paper : f.model).push(e);
  };
  for (const [code, value] of groups) {
    if ((++count & 4095) === 0) {
      budget.now();
      if (count > LIMITS.groups) throw tooLarge(LIMITS.groups, 'group codes');
    }
    if (code === 999) continue;
    if (code !== 0) {
      if (section === '?' && code === 2) section = value.trim().toUpperCase();
      else if (table === '?' && code === 2) table = value.trim().toUpperCase();
      else if (cur) {
        cur.c.push(code);
        cur.v.push(value);
      }
      continue;
    }
    if (cur) done(cur);
    cur = null;
    const t = value.trim().toUpperCase();
    if (t === 'SECTION') section = '?';
    else if (t === 'ENDSEC') section = '';
    else if (t === 'TABLE') table = '?';
    else if (t === 'ENDTAB') table = '';
    else if (t === 'EOF') break;
    else if (section && section !== '?' && section !== 'HEADER' && section !== 'OBJECTS' && section !== 'CLASSES') {
      cur = { t, c: [], v: [] };
      if (++ents > 5 * LIMITS.entities) throw tooLarge(5 * LIMITS.entities, 'entities in the file');
    }
  }
  if (cur) done(cur);
  return f;
}
const tooLarge = (limit: number, what: string) =>
  new ImportError('too-large', `This DXF is too large to read here. The limit is ${limit.toLocaleString('en-US')} ${what}. Save only the one-line as its own file and try again.`);

/** the height of a capital in a type size of 1, as in Helvetica and in the DXF that this program writes */
const CAPITAL = 0.72;

export async function readDxf(data: ArrayBuffer, budget: Budget): Promise<{ drawing: Drawing; notes: string[] }> {
  const bytes = new Uint8Array(data);
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 64));
  if (/^AC10\d\d/.test(head)) throw new ImportError('dwg', 'This file is a DWG. Save it as DXF in the CAD program and import that file.');
  const binary = head.startsWith('AutoCAD Binary DXF');
  let source = '';
  if (!binary) {
    try {
      source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      source = new TextDecoder('windows-1252').decode(bytes);
    }
    if (!/^\s*0\s*\r?\n\s*SECTION/m.test(source.slice(0, 20_000))) throw new ImportError('broken', 'This is not a DXF file, or it is damaged at the start.');
  }
  budget.report(0.1, 'Reading the DXF');
  const f = parse(binary ? binaryGroups(bytes) : asciiGroups(source), budget);
  await budget.pause();
  const notes: string[] = [];
  let ents = f.model;
  if (f.paper.length > 4 * f.model.length || !f.model.length) {
    ents = f.paper;
    notes.push('The model space of this DXF is nearly empty, so the paper space was read.');
  }
  if (!ents.length) throw new ImportError('nothing-found', 'This DXF has no lines in it.');

  // ---- every entity in its place, with blocks taken apart
  let budgetLeft: number = LIMITS.entities;
  type Put = (e: Ent, m: M, layer: Layer, dash: boolean, attrs?: Ent[], outer?: M) => boolean | void;
  const none: Layer = { shown: true, dash: false, color: 7, w: 0 };
  const walk = (list: readonly Ent[], m: M, put: Put, parent: Layer, depth: number, path: readonly string[]): void => {
    for (const e of list) {
      // a shape with a million corners costs more than a line, each time its block is used
      if ((budgetLeft -= 1 + (e.c.length >> 5)) < 0) throw tooLarge(LIMITS.entities, 'shapes, with every block counted as often as it is used');
      budget.check();
      const name = str(e, 8, '0').toUpperCase();
      // things on layer 0 take the layer of the block they are in
      const layer = name === '0' && depth ? parent : (f.layers.get(name) ?? none);
      if (!layer.shown || name === 'DEFPOINTS' || val(e, 60) === 1) continue;
      const lt = str(e, 6, 'BYLAYER').toUpperCase();
      const dash = lt === 'BYLAYER' ? layer.dash : f.dashed.has(lt);
      if (e.t !== 'INSERT') {
        put(e, m, layer, dash);
        continue;
      }
      const key = str(e, 2).toUpperCase();
      const block = f.blocks.get(key);
      const p = at(e);
      const a = (val(e, 50) * Math.PI) / 180;
      const [sx, sy] = [val(e, 41, 1) || 1, val(e, 42, 1) || 1];
      // a block that was inserted from below is mirrored
      const flip = val(e, 230, 1) < 0 ? -1 : 1;
      const cols = Math.min(200, Math.max(1, val(e, 70, 1))),
        rows = Math.min(200, Math.max(1, val(e, 71, 1)));
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          if (--budgetLeft < 0) throw tooLarge(LIMITS.entities, 'shapes, with every block counted as often as it is used');
          budget.check();
          const turn: M = [Math.cos(a) * flip, Math.sin(a), -Math.sin(a) * flip, Math.cos(a), p[0] * flip, p[1]];
          const shift: M = [sx, 0, 0, sy, c * val(e, 44), r * val(e, 45)];
          const base = block?.base ?? [0, 0];
          const mm = mul(mul(m, mul(turn, shift)), [1, 0, 0, 1, -base[0], -base[1]]);
          if (put(e, mm, layer, dash, e.kids, m)) continue;
          if (block && depth < LIMITS.depth && !path.includes(key)) walk(block.ents, mm, put, layer, depth + 1, [...path, key]);
          for (const k of e.kids ?? []) put(k, m, layer, dash);
        }
    }
  };
  const id: M = [1, 0, 0, 1, 0, 0];

  // ---- first pass: how large are the letters, and where is the drawing
  const heights: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const seePoint = (p: P) => {
    xs.push(p[0]);
    ys.push(p[1]);
  };
  walk(
    ents,
    id,
    (e, m) => {
      if (e.t === 'TEXT' || e.t === 'MTEXT' || e.t === 'ATTRIB') {
        if (e.t === 'ATTRIB' && val(e, 70) & 1) return;
        const s = str(e, 1);
        if (s.trim()) heights.push(val(e, 40) * scaleOf(m));
        seePoint(on(m, at(e)));
      } else if (e.t === 'LINE') {
        seePoint(on(m, at(e)));
        seePoint(on(m, at(e, 1)));
      } else if (e.t === 'LWPOLYLINE') for (const v of vertices(e)) seePoint(on(m, v.p));
      else if (e.t === 'POLYLINE') for (const k of e.kids ?? []) seePoint(on(m, at(k)));
      else if (e.t === 'CIRCLE') seePoint(on(m, at(e)));
      else if (e.t === 'ARC' || e.t === 'ELLIPSE') {
        const s = arcOf(e);
        if (s) for (const p of [s.start, ...s.steps.map((q) => q.to)]) seePoint(on(m, p));
      } else if (e.t === 'SPLINE') for (const p of splineOf(e)) seePoint(on(m, p));
      else if (e.t === 'SOLID' || e.t === 'TRACE') for (const p of solidOf(e)) seePoint(on(m, p));
      else if (e.t === 'HATCH' && val(e, 70) === 1) for (const l of loops(e, () => budget.check())) for (const p of [l.start, ...l.steps.map((q) => q.to)]) seePoint(on(m, p));
    },
    none,
    0,
    [],
  );
  if (!xs.length) throw new ImportError('nothing-found', 'This DXF has no lines in it.');
  await budget.pause();
  const spread = (v: number[]): [number, number] => {
    const s = v.sort((a, b) => a - b);
    // a few stray points far away must not decide the size of the sheet
    const [lo, hi] = [s[Math.floor(0.01 * (s.length - 1))]!, s[Math.ceil(0.99 * (s.length - 1))]!];
    const room = 0.25 * (hi - lo) + 1e-6;
    return [Math.max(s[0]!, lo - room), Math.min(s[s.length - 1]!, hi + room)];
  };
  const [x0, x1] = spread(xs);
  const [y0, y1] = spread(ys);
  const hs = heights.filter((h) => h > 0).sort((a, b) => a - b);
  const usual = hs[Math.floor(hs.length / 2)] ?? 0;
  // letters end up about as large as on a plotted sheet, which is what the limits are made for
  const wide = Math.max(x1 - x0, y1 - y0, 1e-6);
  let k = usual > 0 ? 5.6 / usual : 1200 / wide;
  if (k * wide > 12_000) k = 12_000 / wide;
  if (k * wide < 100) k = 100 / wide;
  const edge = 12;
  const d = emptyDrawing((x1 - x0) * k + 2 * edge, (y1 - y0) * k + 2 * edge);
  const page: M = [k, 0, 0, -k, edge - x0 * k, edge + y1 * k];
  const onPage = (p: P) => p[0] > -5 && p[1] > -5 && p[0] < d.w + 5 && p[1] < d.h + 5;

  // ---- second pass: draw
  let sink = new Sink(d);
  let texts = d.texts;
  budgetLeft = LIMITS.entities;
  const ink = (e: Ent, layer: Layer, dash: boolean, fill = false): Ink => {
    const c = val(e, 62, 256);
    const color = c === 256 || c === 0 ? layer.color : Math.abs(c);
    const lw = val(e, 370, -1);
    const w = lw > 0 ? lw / 100 : lw === -1 ? layer.w : 0;
    return { stroke: !fill, fill, fillColor: color, color, w: w > 0 ? w * 2.83 : 0.7, dash };
  };
  const line = (m: M, pts: readonly P[], closed: boolean, i: Ink) => {
    const q = pts.map((p) => on(m, p));
    if (q.length > 1 && q.some(onPage))
      sink.path(
        q[0]!,
        q.slice(1).map((to) => ({ to })),
        closed,
        i,
      );
  };
  const curve = (m: M, start: P, steps: readonly Step[], closed: boolean, i: Ink) => {
    const q = steps.map((s) => (s.c1 && s.c2 ? { to: on(m, s.to), c1: on(m, s.c1), c2: on(m, s.c2) } : { to: on(m, s.to) }));
    const from = on(m, start);
    if (q.length && [from, ...q.map((s) => s.to)].some(onPage)) sink.path(from, q, closed, i);
  };
  const label = (e: Ent, m: M, asLines: string[]) => {
    const size = val(e, 40) * scaleOf(m);
    if (size <= 0 || size > 400) return;
    const multi = e.t === 'MTEXT';
    let a = (val(e, 50) * Math.PI) / 180;
    if (multi && e.c.includes(11)) a = Math.atan2(val(e, 21), val(e, 11));
    const dir = on([m[0], m[1], m[2], m[3], 0, 0], [Math.cos(a), Math.sin(a)]);
    const l = Math.hypot(dir[0], dir[1]) || 1;
    const [ux, uy]: P = [dir[0] / l, dir[1] / l];
    // down the lines of the text, on a page whose y runs down
    const [vx, vy]: P = [-uy, ux];
    const j = val(e, 72),
      jv = val(e, 73);
    const attach = multi ? val(e, 71, 1) : 0;
    const p = on(m, !multi && (j || jv) && e.c.includes(11) ? at(e, 1) : at(e));
    // CAD gives the height of a capital, and a type size is larger
    const type = size / CAPITAL;
    const narrow = multi ? 1 : Math.min(4, Math.max(0.1, val(e, 41, 1) || 1));
    // a paragraph breaks at the width of its column
    const column = multi ? val(e, 41) * scaleOf(m) : 0;
    const lines = asLines.filter((s) => s).flatMap((s) => breakRows(s, type, column * 1.02));
    const h = size * 1.35;
    const step = size * 1.66;
    lines.forEach((s, n) => {
      const w = lettersWidth(s, type) * narrow;
      const back = multi ? ((attach - 1) % 3) / 2 : j === 1 || j === 4 ? 0.5 : j === 2 ? 1 : 0;
      // distance of the baseline from the point it is set at
      const all = (lines.length - 1) * step;
      const drop = multi ? (attach <= 3 ? size : attach <= 6 ? size / 2 - all / 2 : -all) + n * step : jv === 3 ? size : jv === 2 || j === 4 ? size / 2 : 0;
      const b: P = [p[0] - ux * w * back + vx * drop, p[1] - uy * w * back + vy * drop];
      const corner = (u: number, v: number): P => [b[0] + ux * u + vx * v, b[1] + uy * u + vy * v];
      const box: Box = boxOf([corner(0, 0.25 * size), corner(w, 0.25 * size), corner(0, -1.1 * size), corner(w, -1.1 * size)]);
      if (texts.length >= LIMITS.texts) throw tooLarge(LIMITS.texts, 'texts');
      if (onPage(b)) texts.push({ s, rot: (Math.round((Math.atan2(-uy, ux) * 1800) / Math.PI) / 10 + 360) % 360, h, box, set: { at: b, size: type, run: w } } satisfies Text);
    });
  };

  // what the symbols look like that are known by the name of their block. Only the picture for
  // the person who checks the result has them: the reader must not find them a second time.
  const shown = emptyDrawing(d.w, d.h);
  const shownSink = new Sink(shown);
  const draw: Put = (e, m0, layer, dash, attrs, outer) => {
    if (sink.count > LIMITS.pieces || d.circles.length > LIMITS.pieces) throw tooLarge(LIMITS.pieces, 'lines');
    const m = mul(page, m0);
    switch (e.t) {
      case 'INSERT': {
        if (sink === shownSink) return false;
        const name = str(e, 2).slice(0, 255);
        const values: Record<string, string> = {};
        for (const q of attrs ?? []) {
          const v = cadText(str(q, 1))[0]!;
          if (v) values[str(q, 2).toUpperCase().slice(0, 40)] = v;
        }
        const block = f.blocks.get(name.toUpperCase());
        if (!block) return true;
        const box = reach(block, m);
        if (!box) return false;
        // one symbol, not a sheet or a detail
        if (Math.max(box[2] - box[0], box[3] - box[1]) > 260 && !/^OL3D_/i.test(name)) return false;
        const placed = { name: plain(name, 80), attrs: values, box };
        const known = blockKind(values.TYPE || name, placed);
        if (!known || known.sure < 0.6) return false;
        d.placed.push(placed);
        const main = sink;
        sink = shownSink;
        texts = shown.texts;
        walk(block.ents, m0, draw, layer, LIMITS.depth - 3, [name.toUpperCase()]);
        for (const q of attrs ?? []) draw(q, outer ?? m0, layer, dash);
        sink = main;
        texts = d.texts;
        return true;
      }
      case 'LINE':
        line(m, [at(e), at(e, 1)], false, ink(e, layer, dash));
        return;
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const flags = val(e, 70);
        // meshes and surfaces are not a drawing of a circuit
        if (e.t === 'POLYLINE' && flags & (16 | 64)) return;
        const vs = e.t === 'LWPOLYLINE' ? vertices(e) : (e.kids ?? []).filter((v) => !(val(v, 70) & 16)).map((v) => ({ p: at(v), bulge: val(v, 42), w: val(v, 40, val(e, 40)) }));
        if (vs.length < 2) return;
        const w = vs.reduce((most, v) => Math.max(most, v.w), val(e, 43)) * scaleOf(m);
        if (vs.length === 2 && w > 0 && vs.every((v) => Math.abs(Math.abs(v.bulge) - 1) < 0.02)) {
          const [a, b] = [on(m, vs[0]!.p), on(m, vs[1]!.p)];
          const r = Math.hypot(a[0] - b[0], a[1] - b[1]) / 2;
          sink.out.circles.push({ c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r: r + w / 2, filled: w > r, w, dash: false, color: layer.color });
          return;
        }
        const i = ink(e, layer, dash);
        if (w > 0) i.w = w;
        const closed = !!(flags & 1);
        const steps: Step[] = [];
        for (let n = 0; n < vs.length - (closed ? 0 : 1); n++) steps.push(...bulge(vs[n]!.p, vs[(n + 1) % vs.length]!.p, vs[n]!.bulge));
        curve(m, vs[0]!.p, steps, closed, i);
        return;
      }
      case 'CIRCLE':
      case 'ARC':
      case 'ELLIPSE': {
        const s = arcOf(e);
        if (s) curve(m, s.start, s.steps, e.t === 'CIRCLE', ink(e, layer, dash));
        return;
      }
      case 'SPLINE':
        line(m, splineOf(e), false, ink(e, layer, dash));
        return;
      case 'SOLID':
      case 'TRACE': {
        const p = solidOf(e);
        const flat = p.filter((q, n) => n === 0 || q[0] !== p[n - 1]![0] || q[1] !== p[n - 1]![1]);
        line(m, flat, true, ink(e, layer, false, true));
        return;
      }
      case 'HATCH': {
        if (val(e, 70) !== 1) return;
        for (const loop of loops(e, () => budget.check())) curve(m, loop.start, loop.steps, true, ink(e, layer, false, true));
        return;
      }
      case 'TEXT':
        label(e, m, cadText(str(e, 1)));
        return;
      case 'ATTRIB':
        if (!(val(e, 70) & 1)) label(e, m, cadText(str(e, 1)));
        return;
      case 'MTEXT':
        label(e, m, cadText(e.c.map((c, n) => (c === 3 ? e.v[n]! : '')).join('') + str(e, 1), true));
        return;
    }
  };
  /** the room a block takes on the page, without its texts */
  const reach = (b: Block, m: M, depth = 0): Box | null => {
    let out: Box | null = null;
    const add = (q: Box) => (out = out ? join(out, q) : q);
    for (const e of b.ents) {
      if ((budgetLeft -= 1 + (e.c.length >> 5)) < 0) throw tooLarge(LIMITS.entities, 'shapes, with every block counted as often as it is used');
      budget.check();
      if (e.t === 'LINE') add(boxOf([on(m, at(e)), on(m, at(e, 1))]));
      else if (e.t === 'SOLID') add(boxOf([0, 1, 2, 3].map((n) => on(m, at(e, n)))));
      else if (e.t === 'LWPOLYLINE') add(boxOf(vertices(e).map((v) => on(m, v.p))));
      else if (e.t === 'POLYLINE' && e.kids?.length) add(boxOf(e.kids.map((v) => on(m, at(v)))));
      else if (e.t === 'CIRCLE') add(grow(boxOf([on(m, at(e))]), val(e, 40) * scaleOf(m)));
      else if (e.t === 'ARC') {
        const s = arcSteps(at(e), val(e, 40), val(e, 40), 0, (val(e, 50) * Math.PI) / 180, ((val(e, 51) <= val(e, 50) ? val(e, 51) + 360 : val(e, 51)) * Math.PI) / 180);
        add(boxOf([s.start, ...s.steps.map((q) => q.to)].map((q) => on(m, q))));
      } else if (e.t === 'INSERT' && depth < 3) {
        const inner = f.blocks.get(str(e, 2).toUpperCase());
        const a = (val(e, 50) * Math.PI) / 180;
        const [sx, sy, p] = [val(e, 41, 1) || 1, val(e, 42, 1) || 1, at(e)];
        const q =
          inner &&
          reach(inner, mul(m, mul([Math.cos(a) * sx, Math.sin(a) * sx, -Math.sin(a) * sy, Math.cos(a) * sy, p[0], p[1]], [1, 0, 0, 1, -inner.base[0], -inner.base[1]])), depth + 1);
        if (q) add(q);
      }
    }
    return out;
  };
  walk(ents, id, draw, none, 0, []);
  if (sink.count + shownSink.count > LIMITS.pieces) throw tooLarge(LIMITS.pieces, 'lines');
  if (d.placed.length) d.shown = shown;
  budget.report(0.3, 'Looking for symbols');
  return { drawing: d, notes };
}

/** A circle, an arc or an ellipse as curves. Null when it has no size. */
function arcOf(e: Ent): { start: P; steps: Step[] } | null {
  if (e.t === 'ELLIPSE') {
    const [ax, ay] = at(e, 1);
    const long = Math.hypot(ax, ay);
    return long ? arcSteps(at(e), long, long * val(e, 40, 1), Math.atan2(ay, ax), val(e, 41), val(e, 42, 2 * Math.PI)) : null;
  }
  const r = val(e, 40);
  if (r <= 0) return null;
  const from = e.t === 'ARC' ? val(e, 50) : 0;
  let to = e.t === 'ARC' ? val(e, 51) : 360;
  if (to <= from) to += 360;
  const s = arcSteps(at(e), r, r, 0, (from * Math.PI) / 180, (to * Math.PI) / 180);
  if (val(e, 230, 1) >= 0) return s;
  // drawn from below, so it is mirrored
  const turn = (p: P): P => [-p[0], p[1]];
  return { start: turn(s.start), steps: s.steps.map((q) => ({ to: turn(q.to), c1: turn(q.c1!), c2: turn(q.c2!) })) };
}
/** The points that a spline runs through, or those that pull it. */
function splineOf(e: Ent): P[] {
  const pts = pairs(e, 11, 21);
  return pts.length > 1 ? pts : pairs(e, 10, 20);
}
/** The corners of a solid in the order of its outline. */
const solidOf = (e: Ent): P[] => [at(e), at(e, 1), at(e, 3), at(e, 2)];

interface Vertex {
  p: P;
  bulge: number;
  w: number;
}
function vertices(e: Ent): Vertex[] {
  const out: Vertex[] = [];
  e.c.forEach((c, i) => {
    const x = Number(e.v[i]) || 0;
    const last = out[out.length - 1];
    if (c === 10) out.push({ p: [x, 0], bulge: 0, w: 0 });
    else if (!last) return;
    else if (c === 20) last.p[1] = x;
    else if (c === 42) last.bulge = x;
    else if (c === 40 || c === 41) last.w = Math.max(last.w, x);
  });
  return out;
}
function pairs(e: Ent, cx: number, cy: number): P[] {
  const out: P[] = [];
  e.c.forEach((c, i) => {
    if (c === cx) out.push([Number(e.v[i]) || 0, 0]);
    else if (c === cy && out.length) out[out.length - 1]![1] = Number(e.v[i]) || 0;
  });
  return out;
}

/** A piece of an ellipse as curves of at most a quarter turn. */
function arcSteps(c: P, rx: number, ry: number, tilt: number, from: number, to: number): { start: P; steps: Step[] } {
  const span = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, to - from));
  const n = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9));
  const da = span / n;
  const k = (4 / 3) * Math.tan(da / 4);
  const [ct, st] = [Math.cos(tilt), Math.sin(tilt)];
  const put = (x: number, y: number): P => [c[0] + x * rx * ct - y * ry * st, c[1] + x * rx * st + y * ry * ct];
  const steps: Step[] = [];
  let a = from;
  for (let i = 0; i < n; i++, a += da) {
    const b = a + da;
    steps.push({
      c1: put(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      c2: put(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      to: put(Math.cos(b), Math.sin(b)),
    });
  }
  return { start: put(Math.cos(from), Math.sin(from)), steps };
}
/** The bulge of a polyline is the tangent of a quarter of the arc between two corners. */
function bulge(a: P, b: P, k: number): Step[] {
  if (Math.abs(k) < 1e-6) return [{ to: b }];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const chord = Math.hypot(dx, dy);
  if (!chord) return [];
  const sweep = 4 * Math.atan(k);
  const r = chord / 2 / Math.sin(sweep / 2);
  const off = r * Math.cos(sweep / 2);
  const c: P = [(a[0] + b[0]) / 2 - (dy / chord) * off, (a[1] + b[1]) / 2 + (dx / chord) * off];
  const from = Math.atan2(a[1] - c[1], a[0] - c[0]);
  const s = arcSteps(c, Math.abs(r), Math.abs(r), 0, from, from + sweep);
  return s.steps;
}
/** The outlines of a solid hatch that are made of lines and round pieces. */
function loops(e: Ent, tick: () => void): { start: P; steps: Step[] }[] {
  const out: { start: P; steps: Step[] }[] = [];
  let i = e.c.indexOf(91) + 1;
  if (!i) return out;
  const n = Math.min(500, Number(e.v[i - 1]) || 0);
  const next = (c: number): number => {
    while (i < e.c.length && e.c[i] !== c) i++;
    return Number(e.v[i++]) || 0;
  };
  for (let q = 0; q < n && i < e.c.length; q++) {
    const kind = next(92);
    if (kind & 2) {
      const round = next(72);
      next(73);
      const m = Math.min(20_000, next(93));
      const vs: { p: P; b: number }[] = [];
      for (let j = 0; j < m && i < e.c.length; j++, tick()) vs.push({ p: [next(10), next(20)], b: round ? next(42) : 0 });
      if (vs.length > 1) out.push({ start: vs[0]!.p, steps: vs.flatMap((v, j) => bulge(v.p, vs[(j + 1) % vs.length]!.p, v.b)) });
      continue;
    }
    const m = Math.min(20_000, next(93));
    let start: P | null = null;
    const steps: Step[] = [];
    let known = true;
    for (let j = 0; j < m && known && i < e.c.length; j++, tick()) {
      const type = next(72);
      if (type === 1) {
        const [a, b]: [P, P] = [
          [next(10), next(20)],
          [next(11), next(21)],
        ];
        start ??= a;
        steps.push({ to: b });
      } else if (type === 2) {
        const c: P = [next(10), next(20)];
        const [r, from, to] = [next(40), next(50), next(51)];
        const ccw = next(73) === 1;
        const s = ccw ? arcSteps(c, r, r, 0, (from * Math.PI) / 180, (to * Math.PI) / 180) : arcSteps(c, r, r, 0, (-from * Math.PI) / 180, (-to * Math.PI) / 180);
        start ??= s.start;
        steps.push(...s.steps);
      } else known = false;
    }
    if (known && start && steps.length) out.push({ start, steps });
  }
  return out;
}
