/**
 * From symbols and nets to a graph with a direction. Power runs from sources to loads. The
 * distance from the nearest source settles most connections; transfer switches and UPS units are
 * looked at one by one, because both of their ends can reach a source.
 */
import type { NodeType, PortName } from '@openline3d/core';
import { boxOf, dist, gap, grow, join, mid, type P } from '../drawing';
import { asTag, cable, hint, read } from '../grammar';
import type { Sym } from './shapes';
import type { Net, Wire } from './nets';
import { SERVICE, reach as behindOf, voltages } from './sources';
import { toBlocks, type Line } from './words';

export interface Vertex {
  sym: Sym;
  /** made here for a place where several wires meet */
  made?: boolean;
  gone?: boolean;
  text: Line[];
}
export interface Link2 {
  a: number;
  b: number;
  /** where it lands on a and on b */
  pa: P;
  pb: P;
  sure: number;
  wires: number[];
}
export interface Flow {
  from: number;
  to: number;
  port?: PortName;
  sure: number;
  wires: number[];
}
export interface Graph {
  v: Vertex[];
  links: Link2[];
  notes: string[];
  left: { what: string; at: P; text: string }[];
  /** ends of wires with no word at all, and what hangs on that wire */
  open: { at: P; axis: 'h' | 'v'; dir: -1 | 1; long: number; syms: number[]; wires: number[] }[];
}

const power = (s: Sym) => s.kind !== 'aux' && s.kind !== 'end';
const INLINE: ReadonlySet<Sym['kind']> = new Set(['breaker', 'switch', 'fuse', 'transformer']);
/** Names of meters and relays, device numbers, and the ratio of a current transformer. */
const INSTRUMENT = /^(KWHR?|KWM?|MR|MFM|PQM|DMM|EPM|CT|PT|VT|CPT|AM|VM|AS|VS|SPD|FPR|GPR|MFR|\d{2,4}[:/]\d|\d{2}[A-Z]?([,/]\d{2}[A-Z]?)*|\d)$/i;
/** `1200:5 MR`, `50/51 MR 3000:5`, `KWH`: every word on the line belongs to a meter or to its current transformer. */
const metering = (s: string): boolean => {
  const bits = s.split(/[\s()]+/).filter(Boolean);
  return bits.length > 0 && bits.every((b) => INSTRUMENT.test(b) || /^(KWHR?)?\d{2,4}[:/]\d(A)?$|^MR[\d/A-Z]*$|^\d{2}[A-Z]?([/]\d{2}[A-Z]?)+$/i.test(b));
};
/** Wires for signals: a wire that ends at one of these brings no power. */
const SIGNAL_WORDS =
  /\b(SCADA|DDC|BMS|EMCS|ETHERNET|NETWORK|FIBER|MODBUS|RS-?485|CAT ?[56]E?|TELEPHONE|TEL\/DATA|CONTROL (WIRING|CABLE|SIGNAL)|INITIATING DEVICES?|ANNUNCIATOR|PULL STATION|SMOKE DETECTOR|START SIGNAL)\b/i;
/** `20 FT. (MIN.)`, `ELEV. 612.5`, `B.M.` */
const MEASURE = /^\W*(\d+[\d./ -]*\s*(FT|FEET|IN|MM|M|')\.?["']?(\s*\(?(MIN|MAX|TYP)\.?\)?)?|ELEV\.?.*|B\.M\.?.*)\W*$/i;
const POWER_WORDS = /\b(PANEL|PNL|PUMP|MOTOR|FAN|LIGHT|RECEPT|HEATER|FEEDER|LOAD|UPS|HVAC|AHU|CHILLER|POWER|SWBD|MCC|XFMR|TRANSFORMER|KW|HP|KVA)/i;
/** Nothing but the word for a place that is not used yet. */
const UNUSED = /^\W*(SPARES?|SPACE|FUTURE|FUT\.?|(FOR )?FUTURE USE|SPARE (CIRCUIT|BREAKER|FEEDER))\W*$/i;
/** `GROUND PER NEC`, `GND`: an earth lead and no load. `GROUND FLOOR PANEL` is something else. */
const EARTH = /^\W*(TO )?(BUILDING |BLDG )?(GROUND|GRD|GND|EARTH)(ING)?(\s+(PER|TO|ROD|RING|GRID|ELECTRODE|SYSTEM|CONDUCTOR)\b.*)?\W*$/i;
const SOURCE_WORDS = /\b(FROM|UTILITY|UTIL|SERVICE|INCOMING|SOURCE|PRIMARY|GRID|FEEDER\s*(NO\.?\s*)?\d)\b/i;

export function buildGraph(syms: Sym[], nets: Net[], wires: readonly Wire[], lines: readonly Line[], u: number): Graph {
  const v: Vertex[] = syms.map((s) => ({ sym: s, text: [] }));
  const links: Link2[] = [];
  const notes: string[] = [];
  const left: Graph['left'] = [];
  const open: Graph['open'] = [];

  // ---- a static transfer switch is drawn as two switches with one output
  for (const n of nets) {
    const pair = [...new Set(n.landings.map((l) => l.sym))].filter((i) => v[i]!.sym.what === 'static-switch');
    if (pair.length < 2) continue;
    const box = pair.map((i) => v[i]!.sym.box).reduce(join);
    const at = v.push({ sym: { kind: 'sts', what: 'static-pair', box, sure: 0.7, words: pair.flatMap((i) => v[i]!.sym.words) }, text: [] }) - 1;
    for (const m of nets) for (const l of m.landings) if (pair.includes(l.sym)) l.sym = at;
    pair.forEach((i) => (v[i]!.gone = true));
  }

  // ---- a wire that stops a little short of a device, straight in front of its free terminal
  const guessed = new Set<Net>();
  for (const n of nets)
    n.loose = n.loose.filter((e) => {
      const k = e.axis === 'h' ? 0 : 1;
      const far = (s: Sym) => (e.dir > 0 ? s.box[k]! - e.at[k]! : e.at[k]! - s.box[k + 2]!);
      const ahead = syms
        .map((s, i) => ({ s, i }))
        .filter(
          ({ s, i }) =>
            power(s) &&
            !v[i]!.gone &&
            !s.bar &&
            (!s.axis || s.axis === e.axis) &&
            faces(s, e.axis).some((p) => Math.abs(p[1 - k]! - e.at[1 - k]!) < 0.2 * u && (p[k]! - e.at[k]!) * e.dir > 0) &&
            far(s) > 0 &&
            far(s) < (s.ends ? 3.2 : 1.6) * u,
        )
        .sort((p, q) => far(p.s) - far(q.s))[0];
      if (!ahead || n.landings.some((l) => l.sym === ahead.i)) return true;
      const end = faces(ahead.s, e.axis).reduce((p, q) => (dist(p, e.at) < dist(q, e.at) ? p : q));
      const zone = boxOf([e.at, end]);
      const taken = nets.some((m) => m.landings.some((l) => l.sym === ahead.i && dist(l.at, end) < 0.8 * u));
      const blocked =
        wires.some((x) => x.axis !== e.axis && gap(boxOf([x.a, x.b]), zone) === 0) || syms.some((s, i) => i !== ahead.i && s.kind !== 'aux' && gap(s.box, zone) === 0);
      if (taken || blocked) return true;
      n.landings.push({ sym: ahead.i, at: end, wire: -1 });
      guessed.add(n);
      return false;
    });

  // ---- ends of wires that have a word next to them
  const textAt = (p: P, axis: 'h' | 'v', dir: number, reach: number): Line[] => {
    const tip: P = axis === 'h' ? [p[0] + dir * reach * 0.4 * u, p[1]] : [p[0], p[1] + dir * reach * 0.4 * u];
    const near = lines.filter(
      (l) => l.s.length > 1 && gap(l.box, [Math.min(p[0], tip[0]), Math.min(p[1], tip[1]), Math.max(p[0], tip[0]), Math.max(p[1], tip[1])]) < reach * u * 0.55,
    );
    return near.filter((l) => {
      const c = mid(l.box);
      const ahead = axis === 'h' ? (c[0] - p[0]) * dir : (c[1] - p[1]) * dir;
      return ahead > -0.6 * l.h;
    });
  };
  // `FROM BLOWER / SWITCHGEAR / SHEET E-101`: the line that says what it is can be the farthest one
  const blocks = toBlocks(lines).filter((b) => b.lines.length <= 6);
  const whole = (words: Line[]): Line[] => [...new Set(words.flatMap((l) => blocks.find((b) => b.lines.includes(l))?.lines ?? [l]))];
  // the wire on the far side of a revenue meter is still the service
  const through = (i: number) => ['meter', 'circle'].includes(v[i]!.sym.what) && nets.filter((n) => n.landings.some((l) => l.sym === i)).length === 2;
  for (const n of nets) {
    if (!n.landings.some((l) => power(v[l.sym]!.sym) || through(l.sym))) continue;
    for (const e of n.loose) {
      // the free legs of a winding or of a current transformer
      const leg = n.wires.map((i) => wires[i]!).find((x) => dist(x.a, e.at) < 0.05 * u || dist(x.b, e.at) < 0.05 * u);
      const root = leg && (dist(leg.a, e.at) < 0.05 * u ? leg.b : leg.a);
      if (
        leg &&
        root &&
        dist(leg.a, leg.b) < 3.2 * u &&
        (n.links.some((l) => l.what === 'coil' && gap(l.box, [...root, ...root]) < 0.6 * u) ||
          (new Set(n.landings.map((l) => l.sym)).size === 1 && syms.some((q) => q.what === 'windings' && gap(q.box, [...root, ...root]) < 0.35 * u && !facing(q, root, u))))
      )
        continue;
      if (n.links.some((l) => l.what === 'coil' && l.axis !== e.axis && gap(l.box, [...e.at, ...e.at]) < 0.5 * u)) continue;
      let words = textAt(e.at, e.axis, e.dir, 3.2);
      // the name of a service often stands a little to the side of the line that comes in
      if (!words.length) words = textAt(e.at, e.axis, e.dir, 5.5).filter((l) => hint(l.s)?.type === 'utility');
      // the wire behind a current transformer ends at its meter or its ratio, not at a load
      // `TO PUMP STATION` is often written along the last piece of the wire
      if (!words.length && leg && root) {
        const k = e.axis === 'h' ? 0 : 1;
        const last = [...root] as P;
        last[k] = e.at[k]! - e.dir * Math.min(6 * u, Math.abs(e.at[k]! - root[k]!));
        const along = boxOf([e.at, last]);
        words = lines.filter((l) => gap(l.box, along) < 1.2 * u && /^(TO|FROM|FED FROM|FEEDER|FDR)\b/i.test(l.s) && !cable(l.s));
      }
      if (!words.length)
        open.push({
          at: e.at,
          axis: e.axis,
          dir: e.dir,
          long: leg ? dist(leg.a, leg.b) : 0,
          syms: [
            ...new Set(
              n.landings.flatMap((l) => (through(l.sym) ? nets.filter((m) => m.landings.some((q) => q.sym === l.sym)) : [n]).flatMap((m) => m.landings.map((q) => q.sym))),
            ),
          ],
          wires: n.wires,
        });
      const tip: [number, number, number, number] = [...e.at, ...e.at];
      const first = [...words].sort((p, q) => gap(p.box, tip) - gap(q.box, tip))[0];
      if (first && (metering(first.s) || words.every((l) => INSTRUMENT.test(l.s.replace(/[()\s]/g, ''))))) continue;
      if (!words.some((l) => /[A-Za-z]{2}/.test(l.s)) || words.some((l) => /^(CLOSE|TRIP|CLOSE ?\/ ?TRIP)$/i.test(l.s))) continue;
      const run = n.wires.reduce((s, i) => s + dist(wires[i]!.a, wires[i]!.b), 0);
      if (run < 5 * u && words.every((l) => read(l.s).share > 0.7)) continue;
      const i =
        v.push({ sym: { kind: 'end', what: 'wire-end', box: grow([e.at[0], e.at[1], e.at[0], e.at[1]], 0.1 * u), axis: e.axis, sure: 0.35, words: [] }, text: whole(words) }) - 1;
      n.landings.push({ sym: i, at: e.at, wire: -1 });
    }
  }

  // ---- dashed lines are controls in most drawings, and feeders in some
  const count = (n: Net) => new Set(n.landings.filter((l) => power(v[l.sym]!.sym)).map((l) => l.sym)).size;
  const solid = nets.filter((n) => !n.dash && count(n) >= 2).length;
  const dashed = nets.filter((n) => n.dash && count(n) >= 2).length;
  const dashIsWire = dashed >= solid;

  for (const n of nets) {
    const seen = new Map<number, P>();
    for (const l of n.landings) if (!v[l.sym]!.gone && !seen.has(l.sym)) seen.set(l.sym, l.at);
    // one device can touch the same net at both ends only by mistake
    let list = [...seen];
    const hasAux = list.some(([i]) => v[i]!.sym.kind === 'aux');
    if (n.dash && !dashIsWire && hasAux) continue;
    if (n.dash && !dashIsWire) list = list.filter(([i]) => power(v[i]!.sym));
    if (list.length < 2) continue;
    const sure = (n.dash && !dashIsWire) || guessed.has(n) ? 0.45 : 0.92;
    if (list.length === 2) {
      const [[a, pa], [b, pb]] = list as [[number, P], [number, P]];
      links.push({ a, b, pa, pb, sure, wires: n.wires });
      continue;
    }
    const pts = list.map(([, p]) => p);
    const c: P = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    const at = nearestOnWires(
      c,
      n.wires.map((i) => wires[i]!),
    );
    const j = v.push({ sym: { kind: 'bus', what: 'meeting', box: grow([at[0], at[1], at[0], at[1]], 0.2 * u), sure: 0.45, words: [] }, made: true, text: [] }) - 1;
    for (const [i, p] of list) links.push({ a: j, b: i, pa: at, pb: p, sure: sure * 0.97, wires: n.wires });
  }
  return { v, links, notes, left, open };
}

/** Is this the middle of a winding, where its wire belongs, and not one of its tips? */
const facing = (s: Sym, p: P, u: number): boolean => (s.ends ?? []).some((e) => dist(e, p) < 0.8 * u);

/** Where a wire along this axis would meet the symbol. */
const faces = (s: Sym, axis: 'h' | 'v'): P[] => {
  const c = mid(s.box);
  return (
    s.ends ??
    (axis === 'h'
      ? [
          [s.box[0], c[1]],
          [s.box[2], c[1]],
        ]
      : [
          [c[0], s.box[1]],
          [c[0], s.box[3]],
        ])
  );
};

function nearestOnWires(c: P, wires: readonly Wire[]): P {
  let best: P = c;
  let far = Infinity;
  for (const w of wires) {
    const p: P = [Math.min(Math.max(c[0], Math.min(w.a[0], w.b[0])), Math.max(w.a[0], w.b[0])), Math.min(Math.max(c[1], Math.min(w.a[1], w.b[1])), Math.max(w.a[1], w.b[1]))];
    const d = dist(p, c);
    if (d < far) {
      far = d;
      best = p;
    }
  }
  return best;
}

export const adjacency = (g: Graph): Map<number, Link2[]> => {
  const m = new Map<number, Link2[]>();
  for (const l of g.links)
    for (const i of [l.a, l.b]) {
      const q = m.get(i);
      if (q) q.push(l);
      else m.set(i, [l]);
    }
  return m;
};

/**
 * Take off what is not part of the power path: meters, relays, arresters and grounds, and the
 * fuses and small transformers that only feed them. Each one is counted for the report.
 */
export function prune(g: Graph, u: number): void {
  const drop = (i: number, what: string) => {
    const x = g.v[i]!;
    if (x.gone) return;
    x.gone = true;
    if (!x.made) g.left.push({ what, at: mid(x.sym.box), text: [...x.sym.words, ...x.text].map((l) => l.s).join(' ') });
    g.links = g.links.filter((l) => l.a !== i && l.b !== i);
  };
  let adj = adjacency(g);
  // a junction box with a wire in and a wire out is a place on the wire
  g.v.forEach((x, i) => {
    if (!x.gone && x.sym.kind === 'box' && x.sym.words.length === 1 && /^J\.?\s?B\.?$/i.test(x.sym.words[0]!.s) && (adj.get(i) ?? []).length === 2)
      x.sym = { ...x.sym, kind: 'end', what: 'junction-box' };
  });
  const words = (x: Vertex) => [...x.sym.words, ...x.text].map((l) => l.s).join(' ');
  g.v.forEach((x, i) => {
    if (x.gone) return;
    const on = adj.get(i) ?? [];
    // a circle with an M that a wire runs through is a meter; a motor stands at the end of its wire
    const meter = x.sym.what === 'm-circle' && (on.length > 1 || /\bMETER/i.test(words(x)));
    // an arrester or a filter: it goes to ground and nowhere else
    const toGround = (x.sym.kind === 'box' || x.sym.kind === 'end') && on.length > 0 && on.length <= 2 && on.some((l) => g.v[l.a === i ? l.b : l.a]!.sym.what === 'ground');
    const signal = x.sym.kind === 'end' && /^(V|CT|PT|VT|AM|VM|BM|PM|PQM?|DMM|TB|TRIP|ALARM)[-_ ]?\d*[A-Z,]*\b/i.test(words(x)) && !/\bTO\b/i.test(words(x));
    const lines = [...x.sym.words, ...x.text].map((l) => l.s);
    const noPower =
      (x.sym.kind === 'end' || x.sym.what === 'wire-end') &&
      lines.length > 0 &&
      !/\bTO\b/i.test(words(x)) &&
      !POWER_WORDS.test(words(x)) &&
      (lines.some((l) => SIGNAL_WORDS.test(l)) ||
        lines.every((l) => MEASURE.test(l)) ||
        (lines.some((l) => metering(l) && l.length > 2) && lines.every((l) => metering(l) || /\d(AF|AT|KA|MVA)\b/i.test(l))));
    // instrument and control power transformers say so
    const instrument = x.sym.kind === 'transformer' && /\b(PTS?|VTS?|CPTS?|C\.?P\.?T|POTENTIAL|CONTROL POWER)\b/i.test(words(x)) && !/\bKVA\b.*\bKVA\b/i.test(words(x));
    if (
      meter ||
      instrument ||
      toGround ||
      signal ||
      noPower ||
      (/\b(SPD|TVSS|SURGE|ARRESTE?O?RS?)\b/i.test(words(x)) && ['box', 'end', 'load'].includes(x.sym.kind)) ||
      (x.sym.kind === 'switch' && /\b(ALARM|OVER ?TEMP|AUX(ILIARY)?|INTERLOCK)\b/i.test(words(x)))
    )
      x.sym = { ...x.sym, kind: 'aux', what: meter ? 'meter' : signal || noPower ? 'signal' : instrument ? 'instrument' : 'arrester' };
  });
  // A circle or a box with one letter says little. With a load written beside it, at the end of a wire, it is that load.
  g.v.forEach((x, i) => {
    if (x.gone || x.sym.kind !== 'aux' || !['meter', 'circle'].includes(x.sym.what)) return;
    const on = g.links.filter((l) => l.a === i || l.b === i);
    if (on.length !== 1 || (x.sym.words.length && !x.sym.words.every((l) => (l.s.length <= 2 && !/^[AVWK]M?$/i.test(l.s)) || /\d ?(HP|KW|VAC|V)$/i.test(l.s)))) return;
    const beside = x.text.map((l) => l.s).join(' ');
    const r = read(words(x));
    const h = beside ? hint(beside) : null;
    const from = g.v[on[0]!.a === i ? on[0]!.b : on[0]!.a]!;
    const fed = ['breaker', 'fuse', 'switch'].includes(from.sym.kind) && g.links.filter((l) => g.v[l.a] === from || g.v[l.b] === from).length === 2;
    const said = r.hp !== undefined || r.rating.kw !== undefined || r.rating.kva !== undefined || (h?.type === 'load' && h.sure >= 0.55);
    if (!fed || !(said || (from.sym.kind === 'breaker' && !beside && words(x).length <= 1))) return;
    x.sym = { ...x.sym, kind: 'load', what: 'marked-load', sure: said ? 0.55 : 0.35, load: r.hp !== undefined ? 'motor' : (h?.load ?? 'generic') };
  });
  // the label settles what a plain circle is
  for (const [i, x] of g.v.entries()) {
    if (x.gone || !(x.sym.what === 'sine-circle' || (x.sym.sure <= 0.6 && ['hp-circle', 'ac-circle'].includes(x.sym.what)) || (x.sym.what === 'circle' && !x.sym.words.length)))
      continue;
    // one that a wire runs through, or with a word of a meter beside it, is a meter
    if (x.sym.kind === 'aux' && (g.links.filter((l) => l.a === i || l.b === i).length > 1 || /\b(METER|BKR|BREAKER)/i.test(words(x)) || x.text.some((l) => metering(l.s))))
      continue;
    const h = hint(words(x));
    if ((h?.type !== 'generator' && h?.type !== 'utility') || h.sure < 0.6) continue;
    x.sym = { ...x.sym, kind: h.type, sure: 0.7, load: undefined };
  }
  // a stud on the frame of a generator is no load of it
  g.v.forEach((x, i) => {
    if (x.gone || x.sym.kind !== 'end' || x.sym.what !== 'terminal') return;
    const on = g.links.filter((l) => l.a === i || l.b === i);
    const from = on.length === 1 ? (on[0]!.a === i ? on[0]!.b : on[0]!.a) : -1;
    if (from >= 0 && g.v[from]!.sym.kind === 'generator' && g.links.filter((l) => l.a === from || l.b === from).length > 1) x.sym = { ...x.sym, kind: 'aux', what: 'stud' };
  });
  // a meter that a wire runs through does not break the wire
  const passed = new Set<number>();
  g.v.forEach((x, i) => {
    if (
      x.gone ||
      x.sym.what === 'instrument' ||
      (x.sym.kind !== 'aux' &&
        x.sym.kind !== 'end' &&
        !(x.sym.kind === 'box' && !x.sym.words.length && Math.max(x.sym.box[2] - x.sym.box[0], x.sym.box[3] - x.sym.box[1]) < 2.5 * u))
    )
      return;
    const on = g.links.filter((l) => l.a === i || l.b === i);
    if (on.length === 2) {
      const [p, q] = on as [Link2, Link2];
      const a = p.a === i ? p.b : p.a,
        b = q.a === i ? q.b : q.a;
      const at = (l: Link2) => (l.a === i ? l.pa : l.pb);
      const straight = Math.abs(at(p)[0] - at(q)[0]) < 0.5 * u || Math.abs(at(p)[1] - at(q)[1]) < 0.5 * u;
      if (a !== b && straight && g.v[a]!.sym.kind !== 'aux' && g.v[b]!.sym.kind !== 'aux') {
        g.links.push({
          a,
          b,
          pa: p.a === a ? p.pa : p.pb,
          pb: q.a === b ? q.pa : q.pb,
          sure: Math.min(p.sure, q.sure, x.sym.kind === 'aux' ? 0.75 : 0.85),
          wires: [...p.wires, ...q.wires],
        });
        passed.add(i);
        if (x.sym.kind !== 'aux') {
          // a terminal in the middle of a wire is part of the wire
          x.gone = true;
          g.links = g.links.filter((l) => l !== p && l !== q);
        }
      }
    }
  });
  // two or more meters in a row do not break it either
  const row = (i: number): [Link2, Link2] | null => {
    const on = g.links.filter((l) => l.a === i || l.b === i);
    if (g.v[i]!.sym.kind !== 'aux' || on.length !== 2) return null;
    const [p, q] = on as [Link2, Link2];
    const [s, t] = [p, q].map((l) => (l.a === i ? l.pa : l.pb)) as [P, P];
    return Math.abs(s[0] - t[0]) < 0.5 * u || Math.abs(s[1] - t[1]) < 0.5 * u ? [p, q] : null;
  };
  g.v.forEach((x, i) => {
    if (x.gone || passed.has(i) || x.sym.what === 'instrument') return;
    const both = row(i);
    if (!both) return;
    const chain = new Set([i]);
    const ends = both.map((l) => {
      let [at, by] = [i, l];
      for (;;) {
        const o = by.a === at ? by.b : by.a;
        if (chain.has(o)) return null;
        const next = g.v[o]!.sym.what === 'instrument' ? null : row(o);
        if (!next) return { i: o, at: by.a === o ? by.pa : by.pb, l: by };
        chain.add(o);
        [at, by] = [o, next[0] === by ? next[1] : next[0]];
      }
    });
    const [p, q] = ends;
    if (!p || !q || chain.size < 2 || p.i === q.i || [p, q].some((e) => g.v[e.i]!.sym.kind === 'aux')) return;
    g.links.push({ a: p.i, b: q.i, pa: p.at, pb: q.at, sure: Math.min(p.l.sure, q.l.sure, 0.75), wires: [...new Set([...p.l.wires, ...q.l.wires])] });
    chain.forEach((k) => passed.add(k));
  });
  for (let again = true; again; ) {
    again = false;
    adj = adjacency(g);
    const touched = new Set<number>();
    g.v.forEach((x, i) => {
      if (x.gone || x.sym.kind !== 'aux') return;
      if (!passed.has(i)) for (const l of adj.get(i) ?? []) touched.add(l.a === i ? l.b : l.a);
      drop(i, x.sym.what);
      again = true;
    });
    // a small box without a word at the end of a side branch is a control part
    g.v.forEach((x, i) => {
      if (x.gone || x.sym.kind !== 'box' || x.sym.words.length || x.text.length) return;
      const on = adj.get(i) ?? [];
      if (on.length > 1 || Math.max(x.sym.box[2] - x.sym.box[0], x.sym.box[3] - x.sym.box[1]) > 4 * u) return;
      // behind a breaker it is what that breaker feeds
      const next = on[0] ? (on[0].a === i ? on[0].b : on[0].a) : -1;
      if (next >= 0 && x.sym.what === 'circle' && g.v[next]!.sym.kind === 'breaker' && (adj.get(next) ?? []).length === 2) return;
      for (const l of on) touched.add(l.a === i ? l.b : l.a);
      drop(i, 'small box');
      again = true;
    });
    if (!again) break;
    // what only served a meter goes with it
    const queue = [...touched];
    while (queue.length) {
      const i = queue.pop()!;
      const x = g.v[i]!;
      if (x.gone || x.sym.kind === 'aux') continue;
      const on = g.links.filter((l) => l.a === i || l.b === i);
      const small =
        x.sym.kind === 'fuse' ||
        x.sym.kind === 'end' ||
        x.sym.kind === 'switch' ||
        (x.sym.kind === 'transformer' && x.sym.sure < 0.95) ||
        (x.sym.kind === 'bus' && x.made) ||
        x.sym.kind === 'box';
      if (on.length <= 1 && small) {
        for (const l of on) queue.push(l.a === i ? l.b : l.a);
        drop(i, `metering ${x.sym.kind}`);
      }
    }
  }
  // a fuse without a name or a size that leads nowhere served a meter that was not understood
  g.v.forEach((x, i) => {
    if (x.gone || x.sym.kind !== 'fuse' || g.links.filter((l) => l.a === i || l.b === i).length !== 1) return;
    if (![...x.sym.words, ...x.text].some((l) => asTag(l.s).sure > 0.55 || Object.keys(read(l.s).rating).length)) drop(i, 'metering fuse');
  });
  tidyMeetings(g);
}

const plainBar = (x: Vertex) =>
  !!x.sym.bar && !x.sym.placed && ![...x.sym.words, ...x.text].some((l) => l.s.length > 2 && (asTag(l.s).sure > 0.4 || hint(l.s) || Object.keys(read(l.s).rating).length > 0));
/** One wire at each tip and nothing between: new work is drawn heavier than what stays. */
const throughBar = (x: Vertex, i: number, on: readonly Link2[]) => {
  if (on.length !== 2) return false;
  const { a, b } = x.sym.bar!;
  const near = 0.12 * dist(a, b);
  const [p, q] = on.map((l) => (l.a === i ? l.pa : l.pb)) as [P, P];
  return (dist(p, a) < near && dist(q, b) < near) || (dist(p, b) < near && dist(q, a) < near);
};

/** A place where only two things meet is a plain wire, and so is a heavy line without a name that has one wire at each end. */
export function tidyMeetings(g: Graph): void {
  for (let again = true; again; ) {
    again = false;
    const adj = adjacency(g);
    for (let i = 0; i < g.v.length; i++) {
      const x = g.v[i]!;
      if (x.gone || !(x.made || plainBar(x))) continue;
      const on = (adj.get(i) ?? []).filter((l) => g.links.includes(l));
      if (on.length > 2 || (!x.made && !throughBar(x, i, on))) continue;
      if (on.length === 2) {
        const [p, q] = on as [Link2, Link2];
        const a = p.a === i ? p.b : p.a,
          b = q.a === i ? q.b : q.a;
        if (a !== b)
          g.links.push({ a, b, pa: p.a === a ? p.pa : p.pb, pb: q.a === b ? q.pa : q.pb, sure: Math.min(p.sure, q.sure), wires: [...new Set([...p.wires, ...q.wires])] });
      }
      g.links = g.links.filter((l) => l.a !== i && l.b !== i);
      x.gone = true;
      again = true;
      break;
    }
  }
}

/** Groups of items that hang together. */
export function parts(g: Graph): number[][] {
  const adj = adjacency(g);
  const seen = new Set<number>();
  const out: number[][] = [];
  g.v.forEach((x, i) => {
    if (x.gone || seen.has(i)) return;
    const list: number[] = [];
    const stack = [i];
    seen.add(i);
    while (stack.length) {
      const k = stack.pop()!;
      list.push(k);
      for (const l of adj.get(k) ?? []) {
        const o = l.a === k ? l.b : l.a;
        if (!seen.has(o) && !g.v[o]!.gone) {
          seen.add(o);
          stack.push(o);
        }
      }
    }
    out.push(list);
  });
  return out.sort((a, b) => b.length - a.length);
}

/** Say what the ends of wires are: a source, a load, or the same thing drawn elsewhere on the page. */
export function nameEnds(g: Graph, u: number): void {
  const groups = parts(g);
  for (const group of groups) {
    const has = (t: NodeType) => group.some((i) => g.v[i]!.sym.kind === t);
    const ends = group.filter((i) => g.v[i]!.sym.kind === 'end');
    let source = has('utility') || has('generator');
    for (const i of ends) {
      const x = g.v[i]!;
      const text = [...x.sym.words, ...x.text].map((l) => l.s).join(' ');
      const h = text ? hint(text) : null;
      // `100A/3P` beside a small box is a breaker, also when nothing follows it
      const r = read(text).rating;
      if (x.sym.what === 'terminal' && r.poles && r.a && (!h || h.type === 'breaker' || h.sure < 0.5)) {
        x.sym = { ...x.sym, kind: 'breaker', load: undefined, sure: 0.5 };
        continue;
      }
      if (x.sym.what === 'wire-end' && EARTH.test(text)) {
        x.gone = true;
        g.links = g.links.filter((l) => l.a !== i && l.b !== i);
        continue;
      }
      // a bare end that says SPARE carries nothing: the word belongs to the device before it
      const on = g.links.filter((l) => l.a === i || l.b === i);
      const before = on.length === 1 ? g.v[on[0]!.a === i ? on[0]!.b : on[0]!.a]! : undefined;
      if (x.sym.what === 'wire-end' && UNUSED.test(text) && before && ['breaker', 'switch', 'fuse'].includes(before.sym.kind)) {
        before.text.push(...x.sym.words, ...x.text);
        x.gone = true;
        g.links = g.links.filter((l) => l !== on[0]);
        continue;
      }
      // `STS OUTPUT` or `TO PANEL A` at the end of a wire: the power leaves the drawing there
      if (/\bOUTPUT\b|\bSPARE\b|\bFUTURE\b/i.test(text) && h?.type !== 'utility') {
        x.sym.kind = 'load';
        x.sym.load = 'generic';
        x.sym.sure = 0.5;
        continue;
      }
      const lowest = group.every((k) => k === i || g.v[k]!.sym.box[1] <= x.sym.box[1] + 1);
      const from = SOURCE_WORDS.test(text) && !(lowest && /\bFEEDER\b/i.test(text)) && !/^\s*TO\b(?!.*UTILITY)/i.test(text);
      if (h?.type === 'utility' || (from && (h?.type !== 'load' || /^\s*(FED\s+)?FROM\b/i.test(text)))) {
        x.sym.kind = 'utility';
        x.sym.sure = h?.type === 'utility' ? 0.65 : 0.5;
        source = true;
      } else if (h && ['panel', 'load', 'ups', 'ats', 'pdu', 'generator', 'sts', 'battery'].includes(h.type)) {
        x.sym.kind = h.type;
        x.sym.sure = 0.5;
        if (h.load) x.sym.load = h.load;
        if (h.type === 'generator') source = true;
      }
    }
    const rest = ends.filter((i) => g.v[i]!.sym.kind === 'end' && !g.v[i]!.gone);
    if (!source && rest.length) {
      // nothing says where the power comes from: the highest open end is the best guess
      const open = rest.filter((i) => !/\b(FEEDER|TO|LOAD|MOTOR|PUMP)\b/i.test(g.v[i]!.text.map((l) => l.s).join(' ')));
      if (!open.length) open.push(...rest);
      const top = open.reduce((a, b) => (g.v[a]!.sym.box[1] <= g.v[b]!.sym.box[1] ? a : b));
      const above = group.every((i) => i === top || g.v[i]!.sym.box[1] >= g.v[top]!.sym.box[1] - 1);
      if (above) {
        g.v[top]!.sym.kind = 'utility';
        g.v[top]!.sym.sure = 0.35;
      }
    }
    if (!source && !rest.some((i) => g.v[i]!.sym.kind === 'utility')) blankSource(g, group, u);
    for (const i of rest) {
      const s = g.v[i]!.sym;
      if (s.kind === 'end') {
        s.kind = 'load';
        s.load = 'generic';
        s.sure = 0.35;
      }
    }
  }
}

/** `TO EXISTING UTILITY POLE` a little to the side of a bare wire end, in a circuit that has no service yet: the power comes in there. */
export function nameServices(g: Graph, rest: readonly Line[], u: number): void {
  const said = rest.filter((l) => l.s.length < 40 && hint(l.s)?.type === 'utility' && !/\b(METER|TRANSFORMER|XFMR|VAULT|ROOM|PAD|OUTAGE)\b/i.test(l.s));
  if (!said.length) return;
  const blocks = toBlocks(rest.filter((l) => l.s.length < 40));
  const around = new Map(said.map((l) => [l, blocks.find((b) => b.lines.includes(l) && b.lines.length < 4)?.box ?? l.box]));
  for (const group of parts(g)) {
    if (group.some((i) => g.v[i]!.sym.kind === 'utility')) continue;
    const near = g.open
      .flatMap((o) => {
        const at = o.syms.find((i) => group.includes(i) && power(g.v[i]!.sym)) ?? -1;
        return at < 0 ? [] : said.map((l) => ({ o, l, at, far: gap(around.get(l)!, [...o.at, ...o.at]) }));
      })
      .filter((x) => x.far < 8 * u)
      .sort((p, q) => p.far - q.far)[0];
    if (!near) continue;
    const p = near.o.at;
    const n = g.v.push({ sym: { kind: 'utility', what: 'blank-end', box: grow([...p, ...p], 0.1 * u), axis: near.o.axis, sure: 0.5, words: [near.l] }, text: [near.l] }) - 1;
    g.links.push({ a: n, b: near.at, pa: p, pb: p, sure: 0.5, wires: near.o.wires });
  }
}

/** A wire that comes in from the top of a circuit, or from its left, with nothing written on it, is most likely where the power comes from. */
function blankSource(g: Graph, group: readonly number[], u: number): void {
  const gear = group.filter((i) => power(g.v[i]!.sym) && !g.v[i]!.made);
  if (gear.length < 3 || !gear.some((i) => ['breaker', 'bus', 'transformer', 'panel', 'ats'].includes(g.v[i]!.sym.kind) && g.v[i]!.sym.sure >= 0.6)) return;
  const all = boxOf(gear.flatMap((i) => [[g.v[i]!.sym.box[0], g.v[i]!.sym.box[1]] as P, [g.v[i]!.sym.box[2], g.v[i]!.sym.box[3]] as P]));
  const held = (o: Graph['open'][number]) =>
    group.find((i) => g.v[i]!.made && g.links.some((l) => (l.a === i || l.b === i) && l.wires.some((w) => o.wires.includes(w)))) ?? o.syms.find((i) => group.includes(i));
  const wide = all[2] - all[0] > 1.5 * (all[3] - all[1]);
  const ends = g.open.filter((o) => o.dir === -1 && o.long > 1.2 * u && held(o) !== undefined);
  const top = ends.filter((o) => o.axis === 'v' && o.at[1] < all[1] + 0.5 * u).sort((p, q) => p.at[1] - q.at[1])[0];
  const side = ends.filter((o) => o.axis === 'h' && o.at[0] < all[0] + 0.5 * u).sort((p, q) => p.at[0] - q.at[0])[0];
  const from = top ?? (wide ? side : undefined);
  if (!from) return;
  const to = held(from)!;
  const at = g.v.push({ sym: { kind: 'utility', what: 'blank-end', box: grow([...from.at, ...from.at], 0.1 * u), axis: from.axis, sure: 0.3, words: [] }, text: [] }) - 1;
  g.links.push({ a: at, b: to, pa: from.at, pb: from.at, sure: 0.45, wires: from.wires });
}

interface Chain {
  /** hub at each end; -1 where the chain just stops */
  a: number;
  b: number;
  /** devices from a to b */
  mid: number[];
  links: Link2[];
}

export function orient(g: Graph, risers: readonly { bus: number; far: number }[] = []): Flow[] {
  const volts = voltages(g);
  const adj = adjacency(g);
  const live = g.v.map((_, i) => i).filter((i) => !g.v[i]!.gone);
  const kind = (i: number) => g.v[i]!.sym.kind;
  const deg = (i: number) => (adj.get(i) ?? []).length;
  const hub = (i: number) => !(INLINE.has(kind(i)) && deg(i) <= 2);
  const other = (l: Link2, i: number) => (l.a === i ? l.b : l.a);
  const y = (i: number) => mid(g.v[i]!.sym.box)[1];

  // ---- chains of two-ended devices between hubs
  const chains: Chain[] = [];
  const used = new Set<Link2>();
  const walk = (start: number, l0: Link2): void => {
    const c: Chain = { a: start, b: -1, mid: [], links: [l0] };
    used.add(l0);
    let at = other(l0, start);
    for (;;) {
      if (hub(at)) {
        c.b = at;
        break;
      }
      c.mid.push(at);
      const next = (adj.get(at) ?? []).find((l) => !used.has(l));
      if (!next) break;
      used.add(next);
      c.links.push(next);
      at = other(next, at);
    }
    chains.push(c);
  };
  for (const i of live) if (hub(i)) for (const l of adj.get(i) ?? []) if (!used.has(l)) walk(i, l);
  // a string of devices with no hub: begin at its upper end
  const order = live.filter((i) => !hub(i)).sort((p, q) => deg(p) - deg(q) || y(p) - y(q));
  for (const i of order) {
    const l = (adj.get(i) ?? []).find((k) => !used.has(k));
    if (!l) continue;
    walk(i, l);
  }

  const at = new Map<number, Chain[]>();
  chains.forEach((c) => {
    for (const i of new Set([c.a, c.b])) {
      if (i < 0) continue;
      const q = at.get(i);
      if (q) q.push(c);
      else at.set(i, [c]);
    }
  });
  const far = (c: Chain, i: number) => (c.a === i ? c.b : c.a);
  const sources = live.filter((i) => kind(i) === 'utility' || kind(i) === 'generator');
  // without a service, a bar at the very top with one wire on it is the bus of the supplier
  for (const p of parts(g)) {
    if (p.some((i) => kind(i) === 'utility')) continue;
    const top = p.reduce((a, b) => (y(a) <= y(b) ? a : b));
    if (g.v[top]!.sym.bar && deg(top) === 1) sources.push(top);
    // `FROM CB-4 IN SGR-2` on a bar with one wire: it stands for another drawing
    for (const i of p) if (i !== top && g.v[i]!.sym.bar && deg(i) === 1 && g.v[i]!.text.some((l) => /^\W*(FED\s+)?FROM\b/i.test(l.s))) sources.push(i);
  }
  // Three panels at the end of three feeders do not all feed the one bus between them. A riser
  // diagram draws them above it, where a person would otherwise look for the source.
  for (const p of parts(g)) {
    if (p.some((i) => sources.includes(i) || kind(i) === 'battery')) continue;
    const fed = (b: number) =>
      (at.get(b) ?? []).filter((c) => far(c, b) >= 0 && c.mid.some((m) => kind(m) === 'breaker') && kind(far(c, b)) === 'panel' && deg(far(c, b)) === 1).length;
    const best = p.filter((i) => g.v[i]!.sym.bar && !g.v[i]!.made).sort((a, b) => fed(b) - fed(a))[0];
    if (best !== undefined && fed(best) >= 3) sources.push(best);
  }
  // Still nothing: the board that says it is the main one, or the largest at the highest voltage.
  const guessed = new Set<number>();
  for (const p of parts(g)) {
    if (p.some((i) => sources.includes(i))) continue;
    const rank = (i: number): number => {
      const text = [...g.v[i]!.sym.words, ...g.v[i]!.text].map((l) => l.s).join(' ');
      const r = read(text).rating;
      return (
        (/\bSWITCH(BOARD|GEAR)\b|\bSWBD\b|\bSWGR\b|\bMAIN\b(?!\s+(LUGS?|BREAKER))|\bSERVICE ENTRANCE\b|\bMSB\b|\bMDP\b/i.test(text) ? 3 : 0) +
        (r.a ? Math.min(5, Math.max(0, Math.log2(r.a / 100))) : 0) +
        (r.v ? Math.log2(r.v / 100) : 0)
      );
    };
    const [best, next] = p.filter((i) => ['bus', 'panel'].includes(kind(i)) && hub(i) && !g.v[i]!.made).map((i) => ({ i, r: rank(i) })).sort((a, b) => b.r - a.r); // prettier-ignore
    if (!best || best.r < 4 || (next && best.r < next.r + 0.9)) continue;
    sources.push(best.i);
    p.forEach((i) => guessed.add(i));
  }
  const sink = (i: number) => kind(i) === 'load' || kind(i) === 'battery' || kind(i) === 'utility' || kind(i) === 'generator';

  type Out = Map<Chain, number>;
  /** for a transfer switch or UPS: the chains that leave it */
  const leaves = new Map<number, Set<Chain>>();
  /** what it costs to go along a chain: a transformer that steps up is not the way of a utility */
  const cost = (c: Chain, i: number): number => {
    const ids = c.a === i ? [c.a, ...c.mid, ...(c.b >= 0 ? [c.b] : [])] : [...(c.b >= 0 ? [c.b] : []), ...[...c.mid].reverse(), c.a];
    return 1 + (ids.some((k, n) => n > 0 && kind(k) === 'transformer' && volts.steps(k, ids[n - 1]!) === 1) ? 10 : 0);
  };
  // in a plant with a service the generators come second, however close they are drawn
  const service = new Set<number>();
  for (const p of parts(g)) if (p.some((i) => sources.includes(i) && kind(i) !== 'generator' && g.v[i]!.sym.sure >= 0.5)) p.forEach((i) => service.add(i));
  const spread = (without: number, from: readonly number[] = sources): Map<number, number> => {
    const d = new Map<number, number>();
    const open = new Map<number, number>();
    for (const i of from) if (i !== without) open.set(i, kind(i) === 'generator' && service.has(i) ? 40 : 0);
    while (open.size) {
      const [i, n] = [...open].reduce((a, b) => (b[1] < a[1] ? b : a));
      open.delete(i);
      d.set(i, n);
      if (sink(i) && !from.includes(i)) continue;
      for (const c of at.get(i) ?? []) {
        const o = far(c, i);
        if (o < 0 || o === without || d.has(o)) continue;
        const out = leaves.get(i);
        if (out && !out.has(c)) continue;
        if (leaves.get(o)?.has(c)) continue;
        const m = n + cost(c, i);
        if (m < (open.get(o) ?? Infinity)) open.set(o, m);
      }
    }
    return d;
  };
  const landing = (c: Chain, i: number): P => {
    const l = c.a === i ? c.links[0]! : c.links[c.links.length - 1]!;
    return l.a === i ? l.pa : l.pb;
  };
  const open = new Set<number>();
  const special = live.filter((i) => ['ats', 'sts', 'ups'].includes(kind(i)));
  // nearest to a source first, so that later ones see the direction of earlier ones
  const first = spread(-1);
  special.sort((p, q) => (first.get(p) ?? 99) - (first.get(q) ?? 99) || y(p) - y(q));
  for (const i of special) {
    const d = spread(i);
    const list = (at.get(i) ?? []).filter((c) => kind(far(c, i) < 0 ? i : far(c, i)) !== 'battery');
    if (list.length < 2) continue;
    const reach: Out = new Map(list.map((c) => [c, far(c, i) < 0 ? Infinity : (d.get(far(c, i)) ?? Infinity)]));
    const box = g.v[i]!.sym.box;
    const side = (c: Chain) => {
      const p = landing(c, i);
      const e = [Math.abs(p[0] - box[0]), Math.abs(p[1] - box[1]), Math.abs(p[0] - box[2]), Math.abs(p[1] - box[3])];
      return e.indexOf(Math.min(...e));
    };
    const cut = list.filter((c) => reach.get(c) === Infinity);
    let out: Chain[] = [];
    let clear = true;
    if (kind(i) === 'ups') {
      const m = Math.max(...reach.values());
      out = cut.length ? cut : list.filter((c) => reach.get(c) === m);
      if (out.length === list.length) out = list.filter((c) => side(c) === 3);
      if (!out.length || out.length === list.length) out = [list.reduce((a, b) => (landing(a, i)[1] >= landing(b, i)[1] ? a : b))];
    } else if (cut.length === 1 && g.v[i]!.sym.what !== 'static-pair') out = cut;
    // both inputs are known, so everything else leaves it
    else if (kind(i) === 'ats' && cut.length > 1 && list.length - cut.length === 2) out = cut;
    else {
      const pool = cut.length ? cut : list;
      // between the two halves of a static switch is its output
      const depth = (c: Chain) => {
        const p = landing(c, i);
        return Math.min(p[0] - box[0], box[2] - p[0]) / (box[2] - box[0]);
      };
      const inner = g.v[i]!.sym.what === 'static-pair' ? list.filter((c) => depth(c) > 0.3) : [];
      // the one that stands alone on its side of the symbol
      const alone = pool.filter((c) => list.filter((q) => side(q) === side(c)).length === 1);
      // one input is known: of the other two, the one called `MAINS` comes in, and the one with the many feeders goes out
      const pair = kind(i) === 'ats' && cut.length === 2 && list.length === 3 ? cut.map((c) => ({ c, behind: far(c, i) < 0 ? c.mid : behindOf(g, far(c, i), i) })) : [];
      const named = pair.filter((p) => p.behind.slice(0, 1).some((k) => g.v[k]!.text.concat(g.v[k]!.sym.words).some((l) => SERVICE.test(l.s))));
      const big = pair.length ? pair.reduce((a, b) => (b.behind.length > a.behind.length ? b : a)) : null;
      const told =
        big && pair.every((p) => p === big || p.behind.length * 3 <= big.behind.length)
          ? big
          : named.length === 1 && !named[0]!.behind.some((k) => kind(k) === 'ats')
            ? pair.find((p) => p !== named[0])
            : null;
      const low = (cs: Chain[]) => cs.reduce((a, b) => (landing(a, i)[1] >= landing(b, i)[1] ? a : b));
      clear = !!told || inner.length === 1;
      out = [told ? told.c : inner.length === 1 ? inner[0]! : alone.length ? low(alone) : low(pool)];
    }
    leaves.set(i, new Set(out));
    if (!clear) open.add(i);
  }

  const d = spread(-1);
  const flows: Flow[] = [];
  const emit = (c: Chain, down: boolean, sure: number) => {
    const ids = [c.a, ...c.mid, ...(c.b >= 0 ? [c.b] : [])];
    const ls = c.links;
    for (let k = 0; k + 1 < ids.length; k++) {
      const [p, q] = down ? [ids[k]!, ids[k + 1]!] : [ids[k + 1]!, ids[k]!];
      flows.push({ from: p, to: q, sure: Math.min(sure, ls[k]!.sure), wires: ls[k]!.wires });
    }
  };
  // Between two places that both have a source of their own, power can go either way: a tie, or
  // the second way in. The drawing does not say, so the direction stays a question.
  const lit = (start: number, without: Chain): boolean => {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (sources.includes(i)) return true;
      if (sink(i)) continue;
      for (const c of at.get(i) ?? []) {
        const o = far(c, i);
        if (c === without || o < 0 || seen.has(o)) continue;
        // not out through the input of a transfer switch, and not into its output
        if (leaves.has(i) && leaves.get(i)!.has(c)) continue;
        if (leaves.has(o) && !leaves.get(o)!.has(c)) continue;
        seen.add(o);
        stack.push(o);
      }
    }
    return false;
  };
  const way = new Map<Chain, { down: boolean; sure: number; fixed: boolean }>();
  for (const c of chains) {
    const { a, b } = c;
    if (b < 0 && hub(a) && c.mid.length && kind(a) === 'bus') {
      // the open side of a transformer that steps down onto this bus is where the power comes in
      const ids = [a, ...c.mid];
      if (ids.some((k, n) => n > 0 && kind(k) === 'transformer' && volts.steps(k, ids[n - 1]!) === 1)) {
        way.set(c, { down: false, sure: 0.8, fixed: true });
        continue;
      }
    }
    const riser = risers.find((r) => (r.bus === a && r.far === b) || (r.bus === b && r.far === a));
    if (riser && c.mid.length === 1) {
      way.set(c, { down: riser.bus === a, sure: 0.45, fixed: true });
      continue;
    }
    if (b < 0) {
      // it hangs on one hub, or it is a whole string on its own
      const top = hub(a) || y(a) <= y(c.mid[c.mid.length - 1] ?? a);
      way.set(c, { down: kind(a) === 'load' ? false : top, sure: 0.85, fixed: true });
      continue;
    }
    if (a === b) {
      way.set(c, { down: true, sure: 0.3, fixed: true });
      continue;
    }
    const fixed = (i: number): number => {
      const k = kind(i);
      if (k === 'utility' || k === 'generator' || k === 'battery') return 1;
      if (k === 'load') return -1;
      const o = leaves.get(i);
      return o ? (o.has(c) ? 1 : -1) : 0;
    };
    const fa = fixed(a),
      fb = fixed(b);
    if (fa !== fb && (fa === 1 || fb === -1)) way.set(c, { down: true, sure: fa && fb ? 1 : 0.95, fixed: true });
    else if (fa !== fb && (fb === 1 || fa === -1)) way.set(c, { down: false, sure: fa && fb ? 1 : 0.95, fixed: true });
    else {
      const da = d.get(a) ?? Infinity,
        db = d.get(b) ?? Infinity;
      if (da !== db) way.set(c, { down: da < db, sure: 0.95, fixed: false });
      else {
        // equal distance: a tie, or no source at all. Read it the way a person reads the sheet.
        // the middle of a long bar says nothing about a wire at its end
        const [p, q] = [landing(c, a), landing(c, b)];
        const flat = Math.abs(p[1] - q[1]) < Math.abs(p[0] - q[0]) * 0.5;
        way.set(c, { down: flat ? p[0] <= q[0] : p[1] <= q[1], sure: da === Infinity ? 0.6 : 0.8, fixed: false });
      }
    }
  }
  if (sources.length < 60)
    for (const c of chains) {
      const w = way.get(c)!;
      if (c.b < 0 || c.a === c.b || w.sure < 0.8) continue;
      const both = sources.includes(c.a) && sources.includes(c.b);
      // a source nobody drew, or a load with a wire on each side, turns what hangs on it
      const shaky = [c.a, c.b].some((i) => sink(i) && g.v[i]!.sym.sure < 0.7 && deg(i) > 1);
      if (both || shaky || (!w.fixed && lit(c.a, c) && lit(c.b, c))) w.sure = Math.min(w.sure, 0.7);
      // the way out of this transfer switch was a choice between two that looked the same
      else if (open.has(c.a) || open.has(c.b)) w.sure = Math.min(w.sure, 0.75);
    }
  // Power has to leave a bus that it enters. Where a bypass makes a bus look closer to the source
  // than the switch above it, both ends push into the same place: turn the free ones around.
  for (let n = 0; n < 8; n++) {
    let turned = false;
    for (const i of live) {
      if (!hub(i) || sink(i) || special.includes(i)) continue;
      const on = at.get(i) ?? [];
      const into = on.filter((c) => c.a !== c.b && way.get(c)!.down === (c.b === i));
      // a bus where only generators come in is there to feed the others
      const plant = into.filter((c) => way.get(c)!.fixed).every((c) => kind(far(c, i)) === 'generator');
      if (on.length < 2 || into.length < on.length || !into.some((c) => way.get(c)!.fixed)) continue;
      for (const c of into) {
        const o = far(c, i);
        if (way.get(c)!.fixed || o < 0) continue;
        // it would run back into the place where a source comes in
        if (!plant && (at.get(o) ?? []).some((q) => q !== c && sources.includes(far(q, o)))) continue;
        const others = (at.get(o) ?? []).filter((q) => q !== c && way.get(q)!.down === (q.b === o));
        if (!others.length) continue;
        way.set(c, { down: c.a === i, sure: 0.85, fixed: true });
        turned = true;
      }
    }
    if (!turned) break;
  }
  for (const c of chains) {
    const q = way.get(c)!;
    emit(c.a === c.b ? { ...c, b: -1 } : c, q.down, guessed.has(c.a) ? Math.min(q.sure, 0.7) : q.sure);
  }
  return flows;
}

/** Remove the places where wires meet when one item feeds them all, or they all feed one item. */
export function fold(g: Graph, flows: Flow[], weak: (i: number) => boolean): Flow[] {
  let f = flows;
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < g.v.length; i++) {
      const x = g.v[i]!;
      if (x.gone || (!x.made && !weak(i))) continue;
      const into = f.filter((e) => e.to === i),
        out = f.filter((e) => e.from === i);
      if (!into.length && !out.length) continue;
      const one = x.made ? into.length === 1 || out.length === 1 : into.length === 1 && ['panel', 'pdu', 'bus'].includes(g.v[into[0]!.from]!.sym.kind) && !g.v[into[0]!.from]!.made;
      if (!one || !into.length || !out.length) continue;
      f = f.filter((e) => e.from !== i && e.to !== i);
      for (const a of into)
        for (const b of out) if (a.from !== b.to) f.push({ from: a.from, to: b.to, sure: Math.min(a.sure, b.sure), wires: [...new Set([...a.wires, ...b.wires])] });
      x.gone = true;
      again = true;
    }
  }
  return f;
}

/** Which input is which on a transfer switch, a UPS and a load with two cords. */
export function namePorts(g: Graph, flows: Flow[], u: number): void {
  const into = new Map<number, Flow[]>();
  for (const f of flows) {
    const q = into.get(f.to);
    if (q) q.push(f);
    else into.set(f.to, [f]);
  }
  const roots = (i: number): Set<string> => {
    const out = new Set<string>();
    const seen = new Set<number>();
    const stack = [i];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      const t = g.v[k]!.sym.kind;
      if (t === 'utility' || t === 'generator' || t === 'battery') out.add(t);
      for (const f of into.get(k) ?? []) stack.push(f.from);
    }
    return out;
  };
  const SIGN: Record<string, [RegExp, PortName][]> = {
    ats: [
      [/^(N|NORM|NORMAL|SOURCE 1|S1)$/, 'normal'],
      [/^(E|EM|EMER|EMERG|EMERGENCY|S|STBY|STANDBY|ALT|SOURCE 2|S2)$/, 'emergency'],
    ],
    sts: [
      [/^(S?1|SOURCE 1|PREFERRED)$/, 's1'],
      [/^(S?2|SOURCE 2|ALTERNATE)$/, 's2'],
    ],
    ups: [
      [/^(IN|INPUT|RECT|RECTIFIER)$/, 'input'],
      [/^(BYP|BYPASS)$/, 'bypass'],
      [/^DC$/, 'dc'],
    ],
    load: [
      [/^A$/, 'feedA'],
      [/^B$/, 'feedB'],
    ],
  };
  g.v.forEach((x, i) => {
    const k = x.sym.kind;
    if (x.gone || !['ats', 'sts', 'ups', 'load'].includes(k)) return;
    const list = into.get(i) ?? [];
    if (!list.length) return;
    const land = (f: Flow): P => {
      const l = g.links.find((q) => (q.a === i || q.b === i) && q.wires.some((n) => f.wires.includes(n)));
      return l ? (l.a === i ? l.pa : l.pb) : mid(g.v[f.from]!.sym.box);
    };
    const at = new Map(list.map((f) => [f, land(f)]));
    const sorted = [...list].sort((p, q) => at.get(p)![0] - at.get(q)![0] || at.get(p)![1] - at.get(q)![1]);
    const free = new Set(sorted);
    const signs = [...x.sym.words, ...x.text].filter((l) => l.s.length < 12);
    for (const [re, port] of SIGN[k] ?? []) {
      const word = signs.find((l) => re.test(l.s.toUpperCase()));
      if (!word) continue;
      const c = mid(word.box);
      const f = [...free].sort((p, q) => dist(at.get(p)!, c) - dist(at.get(q)!, c))[0];
      if (f && dist(at.get(f)!, c) < 6 * u) {
        f.port = port;
        free.delete(f);
      }
    }
    const rest = sorted.filter((f) => free.has(f));
    if (!rest.length) return;
    const taken = new Set(list.map((f) => f.port));
    if (k === 'ats' || k === 'sts') {
      const names: [PortName, PortName] = k === 'ats' ? ['normal', 'emergency'] : ['s1', 's2'];
      if (k === 'ats') rest.sort((p, q) => Number(onlyGen(roots(p.from))) - Number(onlyGen(roots(q.from))));
      for (const f of rest) {
        const open = names.filter((p) => !taken.has(p));
        const want = k === 'ats' && onlyGen(roots(f.from)) && open.includes('emergency') ? 'emergency' : open[0];
        if (!want) break;
        f.port = want;
        taken.add(want);
      }
    } else if (k === 'ups') {
      for (const f of rest) {
        const r = roots(f.from);
        if (r.has('battery') && r.size === 1) f.port = 'dc';
        else if (/BYP|SBS|SBB/i.test(g.v[f.from]!.text.map((l) => l.s).join(' ')) && !taken.has('bypass')) f.port = 'bypass';
        else if (!taken.has('input')) f.port = 'input';
        else if (!taken.has('bypass')) f.port = 'bypass';
        if (f.port) taken.add(f.port);
      }
    } else if (list.length === 2) {
      for (const f of rest) {
        const p = (['feedA', 'feedB'] as PortName[]).find((n) => !taken.has(n));
        if (p) {
          f.port = p;
          taken.add(p);
        }
      }
    }
  });
}
const onlyGen = (s: Set<string>) => s.has('generator') && !s.has('utility');

export const looksTagged = (x: Vertex) => [...x.sym.words, ...x.text].some((l) => asTag(l.s).sure > 0.55);
