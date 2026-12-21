/**
 * Where the power comes from, asked of the whole net before any wire gets a direction. One wrong
 * source turns every connection around it, so names, voltages and the shape of the net are all
 * asked, and what had to be guessed stays below the limit where the report names it.
 */
import { grow, mid } from '../drawing';
import { hint, read } from '../grammar';
import { parts, type Graph, type Vertex } from './graph';

const saying = (x: Vertex) => [...x.sym.words, ...x.text].map((l) => l.s).join(' ');

const GENERATOR =
  /\b(GENERATORS?|GENSETS?|GEN[- ]SETS?|ENGINE[- ]GENERATOR)\b(?!\s*(ROOM|BLDG|BUILDING|HEATER|CHARGER|BLOCK|LOADS?|PANEL|AUX|FUEL|ACCESS|DAMPER|LOUVERS?|FAN|CONTROL|ANNUNCIATOR|BREAKER|BKR|SWITCHGEAR|BUS))/i;
/** What a generator brings along, and what only stands in its room. */
const NOT_GENERATOR = /\b(FANS?|PUMPS?|HEATERS?|CHARGERS?|LIGHTS?|LIGHTING|RECEPT\w*|LOUVERS?|DAMPERS?|LOAD ?BANK|EF-?\w*|EXH\w*|PANEL|ANNUNCIATOR|CONNECTION|INLET|TO)\b/i;
const FAN = /\b(EX\.?|EXH\.?|EXHAUST|SUPPLY|RETURN|COOLING)\s*FANS?\b/i;
const SERVICE_NAME = /^\W*(UTILITY|UTIL|GRID|MAINS)(\s*(#|NO\.?)?\s*\w{1,2})?\W*$/i;
export const SERVICE = /\b(MAINS?|SERVICE|NORMAL|UTILITY|M\.?C\.?B|M\.?D\.?P)\b/i;

const degree = (g: Graph, i: number) => g.links.filter((l) => l.a === i || l.b === i).length;

/** A round symbol called `GENERATOR #4` with 2000 kW is no load, and the fan of the generator room is no generator. */
export function nameSources(g: Graph): void {
  g.v.forEach((x, i) => {
    if (x.gone || x.made || x.sym.placed) return;
    const s = x.sym;
    const text = saying(x);
    if (s.kind === 'transformer' && degree(g, i) === 1 && !read(text).rating.kva && !read(text).rating.v) {
      // two rings in the case of a generator: its name went to the breaker beside them
      const l = g.links.find((q) => q.a === i || q.b === i)!;
      const cb = g.v[l.a === i ? l.b : l.a]!;
      const named = cb.text.filter((q) => GENERATOR.test(q.s) || /^GEN(SET)?[-\s]?\w*\d\w*$/i.test(q.s));
      if (cb.sym.kind === 'breaker' && named.length && !NOT_GENERATOR.test(saying(cb))) {
        x.sym = { ...s, kind: 'generator', sure: 0.55 };
        const own = cb.text.filter((q) => named.includes(q) || (read(q.s).rating.kw && !read(q.s).rating.a));
        x.text = [...x.text, ...own];
        cb.text = cb.text.filter((q) => !own.includes(q));
        return;
      }
    }
    if (s.kind === 'load' && !['wire-end', 'terminal'].includes(s.what) && GENERATOR.test(text) && !NOT_GENERATOR.test(text)) {
      const r = read(text).rating;
      x.sym = { ...s, kind: 'generator', load: undefined, sure: r.kw || r.kva ? 0.65 : 0.5 };
    } else if (s.kind === 'generator' && FAN.test(text)) x.sym = { ...s, kind: 'load', load: 'motor', sure: 0.5 };
    else if (s.kind === 'transformer' && degree(g, i) === 1 && [...s.words, ...x.text].some((l) => SERVICE_NAME.test(l.s)) && !read(text).rating.kva) {
      // the circles of a service head, drawn over a transformer of its own
      const l = g.links.find((q) => q.a === i || q.b === i)!;
      const next = g.v[l.a === i ? l.b : l.a]!;
      if (next.sym.kind === 'transformer') x.sym = { ...s, kind: 'utility', sure: 0.55 };
    }
  });
}

/** Voltages that the words of a part of the net agree on, from one transformer to the next. */
export function voltages(g: Graph): { steps: (i: number, from: number) => -1 | 0 | 1 } {
  const zone = g.v.map((_, i) => i);
  const root = (i: number): number => (zone[i] === i ? i : (zone[i] = root(zone[i]!)));
  const cuts = (i: number) => g.v[i]!.sym.kind === 'transformer';
  for (const l of g.links) if (!cuts(l.a) && !cuts(l.b)) zone[root(l.a)] = root(l.b);
  const said = new Map<number, Map<number, number>>();
  g.v.forEach((x, i) => {
    // the insulation of a cable (`1000 V`) stands at open ends, so only equipment is asked
    if (x.gone || !['bus', 'utility', 'generator', 'panel', 'ats', 'breaker'].includes(x.sym.kind)) return;
    const v = read(saying(x)).rating.v;
    if (!v) return;
    const m = said.get(root(i)) ?? said.set(root(i), new Map()).get(root(i))!;
    m.set(v, (m.get(v) ?? 0) + (x.sym.kind === 'breaker' ? 1 : 3));
  });
  const best = new Map([...said].map(([z, m]) => [z, [...m].sort((a, b) => b[1] - a[1])[0]![0]]));
  const near = (a: number, b: number) => Math.abs(Math.log(a / b)) < 0.2;
  const at = (from: number): number | undefined => (cuts(from) ? undefined : best.get(root(from)));
  /** through transformer i, coming from its neighbour: 1 up, -1 down, 0 not known */
  const steps = (i: number, from: number): -1 | 0 | 1 => {
    const other = g.links.flatMap((l) => (l.a === i && l.b !== from ? [l.b] : l.b === i && l.a !== from ? [l.a] : []));
    const p = at(from);
    const q = other.map((o) => at(o)).find(Boolean);
    if (p && q && !near(p, q)) return p > q ? -1 : 1;
    const { v, vSecondary: w } = read(saying(g.v[i]!)).rating;
    if (!v || !w || near(v, w)) return 0;
    const [hi, lo] = [Math.max(v, w), Math.min(v, w)];
    if (p) return near(p, hi) ? -1 : near(p, lo) ? 1 : 0;
    if (q) return near(q, lo) ? -1 : near(q, hi) ? 1 : 0;
    return 0;
  };
  return { steps };
}

/**
 * Sources that the drawing implies without a word: the high side of a transformer whose low side
 * feeds a bus, and the second input of a transfer switch. A standby generator on the page does not
 * replace the service: without it everything that is live would be shown without power.
 */
export function implySources(g: Graph, u: number): void {
  const volts = voltages(g);
  const isSource = (i: number) => ['utility', 'generator'].includes(g.v[i]!.sym.kind);
  for (const group of parts(g)) {
    if (group.some((i) => g.v[i]!.sym.kind === 'utility')) continue;
    const standby = group.some(isSource);
    if (standby && !group.some((i) => ['ats', 'sts'].includes(g.v[i]!.sym.kind))) continue;
    for (const i of group) {
      if (g.v[i]!.sym.kind !== 'transformer' || degree(g, i) !== 1) continue;
      const l = g.links.find((q) => q.a === i || q.b === i)!;
      const next = l.a === i ? l.b : l.a;
      if (volts.steps(i, next) !== 1) continue;
      const box = g.v[i]!.sym.box;
      const c = mid(box);
      const land = l.a === i ? l.pa : l.pb;
      const at: [number, number] = [c[0], land[1] > c[1] ? box[1] : box[3]];
      const n = g.v.push({ sym: { kind: 'utility', what: 'blank-end', box: grow([...at, ...at], 0.1 * u), axis: 'v', sure: 0.35, words: [] }, text: [] }) - 1;
      g.links.push({ a: n, b: i, pa: at, pb: at, sure: 0.45, wires: [] });
    }
  }
  g.v.forEach((x, i) => {
    if (x.gone || x.sym.kind !== 'ats' || degree(g, i) < 3) return;
    const sides = g.links.filter((l) => l.a === i || l.b === i).map((l) => reach(g, l.a === i ? l.b : l.a, i));
    if (sides.some((a, k) => sides.some((b, m) => m > k && a.some((n) => b.includes(n))))) return;
    const fed = sides.filter((s) => s.some(isSource));
    if (fed.length !== 1) return;
    // with one input known, a lone end with a rating or without any word is the other one
    const lone = sides.filter((s) => !s.some(isSource) && s.length <= 2 && s.every((n) => g.v[n]!.sym.kind === 'load' || g.v[n]!.sym.kind === 'breaker'));
    const rest = sides.filter((s) => !s.some(isSource) && !lone.includes(s));
    if (lone.length !== 1 || !rest.length) return;
    const end = lone[0]!.find((n) => g.v[n]!.sym.kind === 'load');
    if (end === undefined || g.v[end]!.sym.placed) return;
    const s = g.v[end]!.sym;
    const text = saying(g.v[end]!);
    const h = hint(text);
    if (h?.type === 'load' || h?.type === 'panel' || NOT_GENERATOR.test(text)) return;
    const onlyGen = fed[0]!.every((n) => g.v[n]!.sym.kind !== 'utility');
    // what has a size in kW and no name can still be a load bank or a panel: the report asks
    g.v[end]!.sym = { ...s, kind: onlyGen ? 'utility' : 'generator', load: undefined, sure: 0.35 };
  });
}

/** Everything behind one connection, without going back through i. */
export function reach(g: Graph, start: number, i: number): number[] {
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const k = stack.pop()!;
    for (const l of g.links) {
      const o = l.a === k ? l.b : l.b === k ? l.a : -1;
      if (o < 0 || o === i || seen.has(o) || g.v[o]!.gone) continue;
      seen.add(o);
      stack.push(o);
    }
  }
  return [...seen];
}

/**
 * Three and more breakers side by side between the same two places are not one feeder drawn three
 * times. Their far ends belong to different loads whose wires ran together, so the bus is what
 * feeds them. A source that was only guessed at the far side moves to the bus.
 */
export function freeRisers(g: Graph): { bus: number; far: number }[] {
  const out: { bus: number; far: number }[] = [];
  const at = new Map<number, number[]>();
  g.links.forEach((l) => {
    (at.get(l.a) ?? at.set(l.a, []).get(l.a)!).push(l.b);
    (at.get(l.b) ?? at.set(l.b, []).get(l.b)!).push(l.a);
  });
  const pairs = new Map<string, number>();
  g.v.forEach((x, i) => {
    const on = at.get(i) ?? [];
    if (x.gone || x.sym.kind !== 'breaker' || on.length !== 2 || on[0] === on[1]) return;
    const k = [...on].sort((a, b) => a - b).join(' ');
    pairs.set(k, (pairs.get(k) ?? 0) + 1);
  });
  for (const [k, n] of pairs) {
    if (n < 3) continue;
    const [p, q] = k.split(' ').map(Number) as [number, number];
    const bar = (i: number) => (g.v[i]!.sym.bar && !g.v[i]!.made ? 1 : 0);
    // a bus has a tie to its neighbour; a guessed source and a transfer switch hang on the far side
    const score = (i: number, o: number) =>
      4 * bar(i) +
      ((at.get(i) ?? []).some((b) => b !== o && g.v[b]!.sym.kind === 'breaker' && (at.get(b) ?? []).some((e) => e !== i && e !== o && bar(e))) ? 1 : 0) -
      (at.get(i) ?? []).filter((e) => ['ats', 'panel', 'load'].includes(g.v[e]!.sym.kind) || g.v[e]!.sym.what === 'blank-end').length;
    const [sp, sq] = [score(p, q), score(q, p)];
    if (sp === sq) continue;
    const [bus, far] = sp > sq ? [p, q] : [q, p];
    if (!bar(bus)) continue;
    out.push({ bus, far });
    for (const l of g.links) {
      const o = l.a === far ? l.b : l.b === far ? l.a : -1;
      if (o < 0 || g.v[o]!.sym.kind !== 'utility' || g.v[o]!.sym.sure >= 0.5) continue;
      if (l.a === far) l.a = bus;
      else l.b = bus;
    }
  }
  return out;
}
