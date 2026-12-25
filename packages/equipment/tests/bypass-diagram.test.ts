/** The diagram and the meter on the front of a bypass cabinet, for wirings that are not the usual one. */
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { mimic, type Mimic } from '../src/bypass-cabinet/mimic';
import { meterOf } from '../src/bypass-cabinet/output';
import { meterRows } from '../src/shared/lineup/readings';

const W = 0.5844;
const H = 0.5784;

/** A cabinet from paths such as `U>B>Y>L`: U is a source, L a load, X a UPS outside, Y and Z are buses, all others breakers. A `/` after a name: open. */
function cabinet(text: string) {
  const nodes = new Map<string, Record<string, unknown>>();
  const edges: { id: string; from: string; to: string }[] = [];
  for (const path of text.split(' '))
    path.split('>').reduce<string | null>((from, name) => {
      const id = name.replace('/', '');
      if (!nodes.has(id))
        nodes.set(id, {
          id,
          ...(id[0] === 'U'
            ? { type: 'utility', rating: { v: 480 } }
            : id[0] === 'L'
              ? { type: 'load', load: 'generic', rating: { kw: 50 } }
              : id[0] === 'X'
                ? { type: 'ups', rating: { v: 480, kva: 200 } }
                : { type: /^[YZ]/.test(id) ? 'bus' : 'breaker', in: 'GEAR', ...(name.endsWith('/') ? { normal: 'open' } : {}) }),
        });
      if (from) edges.push({ id: `${from}>${id}`, from, to: id });
      return id;
    }, null);
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 't', name: 'T', nodes: [...nodes.values()], edges, assemblies: [{ id: 'GEAR', kind: 'bypass-cabinet' }] });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { doc: r.doc, model: buildModel(r.doc), ids: r.doc.nodes.filter((n) => n.in).map((n) => n.id) };
}
const draw = (text: string) => {
  const { model, ids } = cabinet(text);
  return mimic(model, ids, W, H);
};
const symbol = (m: Mimic, id: string) => m.symbols.find((s) => s.id === id)!;
const words = (m: Mimic) => m.labels.map((l) => l.text);
/** A line, or a row of lines one after the other, joins two points without a third symbol on the way. */
const joined = (m: Mimic, p: readonly [number, number], q: readonly [number, number]) => {
  const same = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
  const reached = [p];
  for (const at of reached)
    for (const l of m.lines) {
      const to = same(l.a, at) ? l.b : same(l.b, at) ? l.a : null;
      if (to && !reached.some((x) => same(x, to))) {
        if (same(to, q)) return true;
        if (!m.symbols.some((s) => same([s.x, s.y], to))) reached.push(to);
      }
    }
  return false;
};
const spot = (m: Mimic, id: string) => [symbol(m, id).x, symbol(m, id).y] as const;

describe('the diagram of a bypass cabinet', () => {
  it('keeps a path that touches no bus away from the bus', () => {
    const m = draw('U>B>Y U>C>L');
    const bar = m.lines.find((l) => l.w > 0.005)!;
    expect(symbol(m, 'B').x).toBeLessThan(bar.b[0]);
    expect(symbol(m, 'C').x).toBeGreaterThan(bar.b[0]);
    expect(words(m)).toContain('TO L');
  });
  it('links two breakers in series without a bus', () => {
    const m = draw('U>B>C>L');
    expect(joined(m, spot(m, 'B'), spot(m, 'C'))).toBe(true);
    expect(symbol(m, 'B').y).toBeGreaterThan(symbol(m, 'C').y);
    expect(words(m)).toEqual(expect.arrayContaining(['FROM U', 'TO L']));
  });
  it('draws two breakers in series between two buses as one tie, and two side by side as two', () => {
    const one = draw('U>Y>B>C>Z>L');
    expect(symbol(one, 'B').y).toBe(symbol(one, 'C').y);
    expect(symbol(one, 'B').x).toBeLessThan(symbol(one, 'C').x);
    expect(joined(one, spot(one, 'B'), spot(one, 'C'))).toBe(true);
    const two = draw('U>Y>B>Z>L Y>C>Z');
    expect(symbol(two, 'B').x).toBe(symbol(two, 'C').x);
    expect(joined(two, spot(two, 'B'), spot(two, 'C'))).toBe(false);
  });
  it('shows a load that hangs on the bus without a breaker', () => {
    const m = draw('U>B>Y>L');
    const bar = m.lines.find((l) => l.w > 0.005)!;
    expect(words(m)).toContain('TO L');
    expect(m.lines.some((l) => l.a[1] === bar.a[1] && l.b[1] < bar.a[1])).toBe(true);
  });
  it('has room for nine buses in a row', () => {
    const m = draw(`U>M>Y1>${[2, 3, 4, 5, 6, 7, 8, 9].map((i) => `T${i}>Y${i}`).join('>')}>L`);
    for (const s of m.symbols) expect(s.s).toBeGreaterThan(0.004);
    for (const l of m.labels) expect(Math.min(l.w, l.h)).toBeGreaterThan(0);
    for (const [x, y] of m.lines.flatMap((l) => [l.a, l.b])) {
      expect(Math.abs(x)).toBeLessThan(W / 2);
      expect(Math.abs(y)).toBeLessThan(H / 2);
    }
  });
  it('looks at each device once, however often the paths meet again', () => {
    const layers = Array.from({ length: 12 }, (_, i) => [`A${i}`, `B${i}`]);
    const paths = layers.slice(1).flatMap((to, i) => layers[i]!.flatMap((a) => to.map((b) => `${a}>${b}`)));
    const { model, ids } = cabinet(['U>M>A0', 'M>B0', ...paths, 'A11>Y', 'B11>Y'].join(' '));
    let looks = 0;
    const get = model.outgoing.get.bind(model.outgoing);
    model.outgoing.get = (id) => (looks++, get(id));
    mimic(model, ids, W, H);
    expect(looks).toBeLessThan(ids.length * ids.length * 2);
  });
});

describe('the meter of a bypass cabinet', () => {
  it('reads the bus that the loads hang on, not the first one', () => {
    const { doc, model, ids } = cabinet('U>M>Y>T/>Z>F>L');
    const at = meterOf(model, ids);
    expect(at).toEqual({ id: 'Z', label: 'OUTPUT METER' });
    const views = createSession(doc).getState().views;
    expect(meterRows(views.Y!, model.nodes.get('Y')!)).not.toBeNull();
    expect(meterRows(views[at.id]!, model.nodes.get(at.id)!)).toBeNull();
  });
  it('takes the bus in front of the UPS for an input', () => {
    const { model, ids } = cabinet('U>Y>I>X>O>Z>F>L Y>M/>Z');
    expect(meterOf(model, ids)).toEqual({ id: 'Z', label: 'OUTPUT METER' });
  });
  it('names its bus when there are two outputs, or none', () => {
    for (const wires of ['U>Y>F>L Y>T>Z>G>L2', 'U>M>Y']) {
      const { model, ids } = cabinet(wires);
      expect(meterOf(model, ids)).toEqual({ id: 'Y', label: 'METER Y' });
    }
  });
});
