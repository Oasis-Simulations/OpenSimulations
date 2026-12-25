import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, SWITCHING, type Model, type OneLine, type ResolvedUnit, type UnitContext, type UnitSpec, type V3 } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { listUnits } from '../../layout/src/index';
import { mimic } from '../src/bypass-cabinet/mimic';
import { bypassCabinetSpec } from '../src/bypass-cabinet/spec';
import { lvSwitchgearSpec } from '../src/lv-switchgear/spec';
import { lineupProps } from '../src/shared/lineup/arrange';
import { batteryRows, flagOf, lampsLit, supplyOf, tripRows, type Seen } from '../src/shared/lineup/readings';
import { mccSpec } from '../src/mcc/spec';
import { mvSwitchgearSpec } from '../src/mv-switchgear/spec';
import { panelboardSpec, type PanelProps } from '../src/panelboard/spec';
import { switchboardSpec } from '../src/switchboard/spec';

const SPECS: Record<string, UnitSpec> = {
  'lv-switchgear': lvSwitchgearSpec,
  switchboard: switchboardSpec,
  'mv-switchgear': mvSwitchgearSpec,
  'bypass-cabinet': bypassCabinetSpec,
  mcc: mccSpec,
  panelboard: panelboardSpec,
};

const parse = (doc: unknown): Model => {
  const r = parseOneLine(doc);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return buildModel(r.doc);
};
/** The assembly `id` of a document, as the viewer hands it to a spec. */
const contextOf = (model: Model, id: string): UnitContext => {
  const u = listUnits(model).find((x) => x.ctx.assembly?.id === id);
  if (!u) throw new Error(`no unit ${id}`);
  return u.ctx;
};

interface Gear {
  v?: number;
  a?: number;
  feeders: number;
  /** breaker sizes, used in turn; empty for none given */
  frames?: number[];
  form?: 'one-main' | 'two-mains' | 'no-main';
  load?: Record<string, unknown>;
}
/** A lineup GEAR: feeders alternate between the buses, each with a load of its own. */
function gear(kind: string, { v, a, feeders, frames = [], form = 'one-main', load = {} }: Gear): UnitContext {
  const rating = { ...(v ? { v } : {}), ...(a ? { a } : {}) };
  const rated = Object.keys(rating).length ? { rating } : {};
  const nodes: Record<string, unknown>[] = [];
  const edges: { id: string; from: string; to: string }[] = [];
  const link = (from: string, to: string) => edges.push({ id: `${from}>${to}`, from, to });
  const breaker = (id: string, role: string, amps?: number, normal?: string) =>
    nodes.push({ id, type: 'breaker', in: 'GEAR', role, ...(normal ? { normal } : {}), ...(amps ? { rating: { a: amps } } : {}) });
  const buses = form === 'two-mains' ? [1, 2] : [1];
  for (const n of buses) {
    nodes.push({ id: `U${n}`, type: 'utility', ...(v ? { rating: { v } } : {}) }, { id: `BUS${n}`, type: 'bus', in: 'GEAR', ...rated });
    if (form === 'no-main') link(`U${n}`, `BUS${n}`);
    else {
      breaker(`M${n}`, 'main', a);
      link(`U${n}`, `M${n}`);
      link(`M${n}`, `BUS${n}`);
    }
  }
  if (form === 'two-mains') {
    breaker('T', 'tie', a, 'open');
    link('BUS1', 'T');
    link('T', 'BUS2');
  }
  for (let i = 0; i < feeders; i++) {
    breaker(`F${i + 1}`, 'feeder', frames[i % (frames.length || 1)]);
    nodes.push({ id: `L${i + 1}`, type: 'load', load: 'generic', ...load });
    link(`BUS${buses[i % buses.length]}`, `F${i + 1}`);
    link(`F${i + 1}`, `L${i + 1}`);
  }
  return contextOf(parse({ schema: 'open-line-3d/1', id: 't', name: 'T', nodes, edges, assemblies: [{ id: 'GEAR', kind, ...rated }] }), 'GEAR');
}

const span = (c: V3, s: V3, i: 0 | 1 | 2) => [c[i] - s[i] / 2, c[i] + s[i] / 2] as const;

/** What every lineup has to keep to, whatever the document says. */
function check(spec: UnitSpec, ctx: UnitContext): ResolvedUnit {
  const u = spec.resolve(ctx);
  const [w, h, d] = u.size;
  const e = 1e-3;
  for (const p of u.parts) {
    const [x0, x1] = span(p.center, p.size, 0);
    const [y0, y1] = span(p.center, p.size, 1);
    const [z0, z1] = span(p.center, p.size, 2);
    const inside = x0 >= -w / 2 - e && x1 <= w / 2 + e && y0 >= -e && y1 <= h + e && z0 >= -d / 2 - e && z1 <= d / 2 + 0.15;
    expect(inside, `${p.part} of ${p.id} is inside`).toBe(true);
  }
  expect(u.parts.filter((p) => p.part === 'body').map((p) => p.id)).toEqual([ctx.assembly?.id ?? ctx.ids[0]]);
  for (const id of ctx.ids) {
    expect(
      u.parts.some((p) => p.id === id),
      `${id} has a part`,
    ).toBe(true);
    for (const end of ['line', 'load'] as const)
      expect(
        u.ports.some((p) => p.id === id && p.end === end),
        `${id} has a ${end} port`,
      ).toBe(true);
  }

  // the room puts the click on the handle and keeps the plate free: both lie in the cell of their device, apart from each other
  for (const c of u.parts.filter((p) => p.part === 'cell')) {
    const [plate, handle] = ['nameplate', 'handle'].map((k) => u.parts.find((p) => p.id === c.id && p.part === k));
    if (!SWITCHING.has(ctx.model.nodes.get(c.id)!.node.type)) continue;
    if (spec.kind === 'bypass-cabinet' && !handle) continue;
    expect(plate && handle, `${c.id} has a plate and a handle`).toBeTruthy();
    const box = (p: NonNullable<typeof plate>) => [p.center[0] - p.size[0] / 2, p.center[0] + p.size[0] / 2, p.center[1] - p.size[1] / 2, p.center[1] + p.size[1] / 2] as const;
    const [cl, cr, cb, ct] = box(c);
    const [pl, pr, pb, pt] = box(plate!);
    const [hl, hr, hb, ht] = box(handle!);
    expect(pl >= cl - 0.001 && pr <= cr + 0.001 && pb >= cb - 0.001 && pt <= ct + 0.001, `plate of ${c.id} is in its cell`).toBe(true);
    // the controls of tall medium-voltage gear are in the door above the breaker
    if (!u.props!.controlsAbove) expect(hl >= cl - 0.001 && hr <= cr + 0.001 && hb >= cb - 0.001 && ht <= ct + 0.001, `handle of ${c.id} is in its cell`).toBe(true);
    expect(pr <= hl || pl >= hr || pt <= hb || pb >= ht, `${c.id}: plate and handle are apart`).toBe(true);
  }
  const devices = u.parts.filter((p) => p.part === 'cell');
  devices.forEach((p, i) => {
    for (const q of devices.slice(i + 1)) {
      const gap = ([0, 1] as const).some(
        (k) => span(p.center, p.size, k)[1] <= span(q.center, q.size, k)[0] + e || span(q.center, q.size, k)[1] <= span(p.center, p.size, k)[0] + e,
      );
      expect(gap, `${p.id} and ${q.id} do not overlap`).toBe(true);
    }
  });

  const spots = new Set<string>();
  for (const p of u.ports) {
    expect(p.at[1]).toBeCloseTo(h, 3);
    expect(Math.abs(p.at[0])).toBeLessThanOrEqual(w / 2);
    expect(Math.abs(p.at[2])).toBeLessThanOrEqual(d / 2);
    spots.add(p.at.join());
  }
  expect(spots.size, 'one spot for each conductor').toBe(u.ports.length);

  if (u.sections) {
    expect(u.sections.reduce((s, x) => s + x.width, 0)).toBeLessThanOrEqual(w + e);
    for (const s of u.sections) {
      const cells = [...s.cells].sort((p, q) => p.y0 - q.y0);
      cells.forEach((c, i) => {
        expect(c.y1).toBeGreaterThan(c.y0);
        // blanks fill what no device takes
        if (i) expect(c.y0).toBeCloseTo(cells[i - 1]!.y1, 3);
      });
      expect(cells.at(-1)!.y1).toBeLessThanOrEqual(h + e);
    }
    const placed = u.sections.flatMap((s) => s.cells.flatMap((c) => (c.id ? [c.id] : [])));
    expect(new Set(placed).size).toBe(placed.length);
    expect([...placed].sort()).toEqual(ctx.ids.filter((id) => ctx.model.nodes.get(id)!.node.type !== 'bus').sort());
  }
  expect(JSON.parse(JSON.stringify(u.props))).toEqual(u.props);
  expect(spec.resolve(ctx)).toEqual(u);
  return u;
}
const uses = (u: ResolvedUnit) => u.sections!.map((s) => s.use);
const sectionOf = (u: ResolvedUnit, id: string) => u.sections!.findIndex((s) => s.cells.some((c) => c.id === id));

describe('the samples', () => {
  const sample = (name: string) => parse(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  const seen = new Set<string>();
  for (const name of ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'])
    it(`${name}: every lineup resolves`, () => {
      for (const { ctx } of listUnits(sample(name))) {
        const spec = ctx.assembly && SPECS[ctx.assembly.kind];
        if (!spec) continue;
        check(spec, ctx);
        seen.add(spec.kind);
      }
    });
  it('show each lineup kind that has devices', () => {
    expect([...seen].sort()).toEqual(['bypass-cabinet', 'lv-switchgear', 'mcc', 'mv-switchgear', 'panelboard', 'switchboard']);
  });
});

describe('any document', () => {
  for (const [kind, spec] of Object.entries(SPECS))
    it(`${kind} takes one device, 24 devices, no ratings and odd voltages`, () => {
      const mv = kind === 'mv-switchgear';
      const some = { v: mv ? 13800 : 480, a: mv ? 2000 : 800 };
      const frames = mv ? [600, 1200, 2000, 3000] : [20, 100, 225, 400, 800];
      check(spec, gear(kind, { feeders: 1, form: 'no-main' }));
      check(spec, gear(kind, { feeders: 24 }));
      check(spec, gear(kind, { feeders: 24, form: 'two-mains' }));
      for (const feeders of [0, 1, 2, 3, 7, 24]) for (const form of ['one-main', 'two-mains', 'no-main'] as const) check(spec, gear(kind, { ...some, feeders, frames, form }));
      for (const v of [208, 600, 4160, 34500]) check(spec, gear(kind, { ...some, v, feeders: 5, frames }));
      for (const a of [100, 1200, 1600, 3000, 4000, 6000]) check(spec, gear(kind, { ...some, a, feeders: 5, frames: [a] }));
    });
});

describe('main, feeders, tie, feeders, main', () => {
  for (const kind of ['lv-switchgear', 'switchboard', 'mv-switchgear', 'bypass-cabinet'])
    it(kind, () => {
      const u = check(SPECS[kind]!, gear(kind, { v: kind === 'mv-switchgear' ? 13800 : 480, a: 3000, feeders: 24, frames: [1200], form: 'two-mains' }));
      const n = u.sections!.length;
      const [m1, t, m2] = ['M1', 'T', 'M2'].map((id) => sectionOf(u, id)) as [number, number, number];
      // a pull section may stand outside a main
      expect(m1).toBeLessThanOrEqual(1);
      expect(m2).toBeGreaterThanOrEqual(n - 2);
      expect(t).toBeGreaterThan(m1);
      expect(t).toBeLessThan(m2);
      // feeders of a bus stand between its main and the tie, or below one of them
      for (let i = 1; i <= 24; i++) {
        const s = sectionOf(u, `F${i}`);
        const [lo, hi] = i % 2 ? [m1, t] : [t, m2];
        expect(s).toBeGreaterThanOrEqual(lo);
        expect(s).toBeLessThanOrEqual(hi);
      }
    });
});

describe('handles within reach', () => {
  // NEC 404.8: the middle of the grip is no more than 6 ft 7 in above the floor
  const LIMIT = 79 * 0.0254;
  for (const kind of ['switchboard', 'bypass-cabinet', 'panelboard'])
    it(kind, () => {
      for (const frame of [20, 100, 225, 400, 600, 800])
        for (const feeders of [1, 6, 24]) {
          const u = check(SPECS[kind]!, gear(kind, { v: 480, a: 800, feeders, frames: [frame] }));
          for (const p of u.parts) if (p.part === 'cell') expect(p.center[1], `${p.id} of ${frame} A`).toBeLessThanOrEqual(LIMIT);
        }
    });
  it('mcc', () => {
    const u = check(mccSpec, gear('mcc', { v: 480, a: 800, feeders: 24, frames: [100] }));
    // the lever at rest in the closed position, 0.12 m below the top of its unit
    for (const s of u.sections!) for (const c of s.cells) if (c.id) expect(c.y1 - 0.12).toBeLessThanOrEqual(LIMIT);
  });
});

describe('sizes by rating', () => {
  const size = (kind: string, g: Partial<Gear>) => check(SPECS[kind]!, gear(kind, { feeders: 3, ...g })).size;
  it('low-voltage switchgear deepens for large breakers', () => {
    const small = size('lv-switchgear', { v: 480, a: 2000, frames: [800] });
    expect(small[1]).toBeCloseTo(2.337, 3);
    expect(small[2]).toBeCloseTo(1.524, 3);
    expect(size('lv-switchgear', { v: 480, a: 4000, frames: [800] })[2]).toBeCloseTo(1.829, 3);
  });
  it('switchboard follows the depth table', () => {
    expect([2000, 3000, 4000].map((a) => size('switchboard', { v: 480, a, frames: [100] })[2])).toEqual([0.6096, 0.9144, 1.2192].map((d) => expect.closeTo(d, 3)));
  });
  it('medium-voltage switchgear changes with the voltage class', () => {
    const at = (v: number) => check(mvSwitchgearSpec, gear('mv-switchgear', { v, a: 1200, feeders: 4, frames: [1200] }));
    // two feeders in a section at 15 kV, one above that
    expect(at(13800).sections).toHaveLength(3);
    expect(at(25000).sections).toHaveLength(5);
    const top = at(34500);
    expect(top.sections).toHaveLength(5);
    expect(top.sections![0]!.width).toBeCloseTo(1.067, 3);
    expect(top.size[2]).toBeCloseTo(3.159, 3);
  });
  it('motor starters take the height of their size', () => {
    const height = (kw: number, v = 480) => {
      const u = check(mccSpec, gear('mcc', { v, a: 800, feeders: 1, frames: [100], load: { load: 'motor', rating: { kw } } }));
      const c = u.sections!.flatMap((s) => s.cells).find((x) => x.id === 'F1')!;
      return Math.round((c.y1 - c.y0) / 0.0254);
    };
    expect([5, 15, 30, 70, 140, 250].map((kw) => height(kw))).toEqual([12, 12, 18, 24, 36, 48]);
    // kW ratings stand for standard horsepower: 100, 200 and 400 hp are the largest of their sizes
    expect([75, 150, 300].map((kw) => height(kw))).toEqual([24, 36, 48]);
    // the 230 V column: 7.5, 15, 30, 50, 100 and 200 hp
    expect([5.5, 11, 22, 37, 75, 150].map((kw) => height(kw, 230))).toEqual([12, 12, 18, 24, 36, 48]);
    expect(height(160, 230)).toBe(72);
  });
});

describe('switchboard', () => {
  const board = (a: number, drawout?: boolean) => {
    const ctx = gear('switchboard', { v: 480, a, feeders: 1, frames: [100] });
    if (drawout !== undefined) ctx.model.nodes.get('M1')!.node.params = { drawout };
    const u = check(switchboardSpec, ctx);
    return { face: lineupProps(u).faces.M1, depth: Math.round(u.size[2] / 0.0254), width: Math.round(u.sections![sectionOf(u, 'M1')]!.width / 0.0254) };
  };
  it('has a main that fits its depth at every rating', () => {
    // molded case mains go into 24 in, stationary power breakers need 36 in, drawout ones 48 in
    for (const a of [400, 800, 1200]) expect(board(a), `${a} A`).toEqual({ face: 'mccb-large', depth: 24, width: 30 });
    for (const a of [1600, 2000, 2500]) expect(board(a), `${a} A`).toEqual({ face: 'mccb-large', depth: 24, width: 36 });
    expect(board(3000)).toEqual({ face: 'fixed', depth: 36, width: 36 });
    expect(board(4000)).toEqual({ face: 'fixed', depth: 48, width: 42 });
    for (const a of [800, 1600, 2000, 3000]) expect(board(a, true), `${a} A, drawout`).toEqual({ face: 'drawout', depth: 48, width: 36 });
  });
  it('has a pull section only where a large service arrives', () => {
    const pulls = (a: number) => uses(check(switchboardSpec, gear('switchboard', { v: 480, a, feeders: 2, frames: [100] }))).filter((x) => x === 'transition').length;
    expect([800, 1200, 1600, 4000].map(pulls)).toEqual([0, 0, 1, 1]);
  });
});

/** Mixes of breaker sizes, the same ones in each run. */
function mixes(frames: readonly number[], count = 60): number[][] {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  return Array.from({ length: count }, () => Array.from({ length: 1 + next(11) }, () => frames[next(frames.length)]!));
}
/** Frames of the breakers of each section, from the top cell down. null is a cell without a breaker. */
const stacks = (u: ResolvedUnit) => u.sections!.map((s) => ({ use: s.use, inches: Math.round(s.width / 0.0254), cells: s.cells.map((c) => c.frameA ?? null) }));
const over = (cells: readonly (number | null)[], a: number) => cells.filter((f) => (f ?? 0) > a).length;

describe('feeders of low-voltage switchgear', () => {
  it('keep to the section drawings of the three guides', () => {
    for (const frames of mixes([800, 1600, 2000, 3200]))
      for (const form of ['one-main', 'two-mains'] as const)
        for (const a of [2000, 4000]) {
          const u = check(lvSwitchgearSpec, gear('lv-switchgear', { v: 480, a, feeders: frames.length, frames, form }));
          for (const s of stacks(u).filter((x) => x.use === 'feeder')) {
            expect(s.inches).toBe(22);
            // Eaton DG019004EN p. 20.1-25 note b: two of 3200 A at most, one of them a main or a tie
            expect(over(s.cells, 2000)).toBeLessThanOrEqual(1);
            // note d: three of 2000 A at most, in B, C and D
            expect(over(s.cells, 1600)).toBeLessThanOrEqual(3);
            // Siemens section 12 p. 12-24: no 3200 A in A; Eaton note c: no 2000 A there without asking
            expect(s.cells[0] ?? 0).toBeLessThanOrEqual(1600);
            // Schneider 6037CT9901 p. 135: 800 to 1600 A round a 3200 A breaker
            if (over(s.cells, 2000)) expect(over(s.cells, 1600)).toBe(1);
          }
        }
  });
  it('of 4000 and 5000 A stand in B and C of a 32 in section (Siemens section 12 p. 12-24)', () => {
    const u = check(lvSwitchgearSpec, gear('lv-switchgear', { v: 480, a: 5000, feeders: 3, frames: [4000, 5000, 4000] }));
    expect(stacks(u).filter((s) => s.use === 'feeder')).toEqual([
      { use: 'feeder', inches: 32, cells: [null, 4000, 5000, null] },
      { use: 'feeder', inches: 32, cells: [null, 4000, null, null] },
    ]);
  });
  it('go below a main only when that saves a section', () => {
    const at = (feeders: number) => stacks(check(lvSwitchgearSpec, gear('lv-switchgear', { v: 480, a: 2000, feeders, frames: [800] }))).map((s) => over(s.cells, 0));
    expect(at(2)).toEqual([3]);
    expect(at(4)).toEqual([1, 4]);
    expect(at(5)).toEqual([2, 4]);
  });
});

describe('medium-voltage lineups', () => {
  const resolve = (v: number, a: number, frames: number[], form: Gear['form'] = 'two-mains') =>
    check(mvSwitchgearSpec, gear('mv-switchgear', { v, a, feeders: frames.length, frames, form }));
  it('have the tie in the upper half, with no breaker beside it at that level (Eaton DG022001EN p. 5.1-30 to 5.1-33, figure 5.1-23 note 1)', () => {
    for (const frames of mixes([1200, 2000]))
      for (const a of [1200, 2000, 3000]) {
        const s = stacks(resolve(13800, a, frames));
        const t = s.findIndex((x) => x.use === 'tie');
        expect(s[t]!.cells[0]).toBe(a);
        expect(s[t + 1]!.cells[0]).toBeNull();
      }
    // a lineup without feeders: the main with its transformers above is that neighbour
    expect(stacks(resolve(13800, 1200, [])).map((x) => x.use)).toEqual(['main', 'tie', 'main']);
  });
  it('stack only the pairs of figure 5.1-24 on p. 5.1-33', () => {
    for (const frames of mixes([1200, 2000, 3000]))
      for (const form of ['one-main', 'two-mains'] as const)
        for (const a of [1200, 2000, 3000])
          for (const { cells } of stacks(resolve(13800, a, frames, form))) {
            expect(over(cells, 1200), 'one breaker of 2000 A in a section').toBeLessThanOrEqual(1);
            if (over(cells, 2000)) expect(over(cells, 0), 'a 3000 A breaker alone').toBe(1);
          }
  });
  it('take no more sections than the pairs ask for', () => {
    // 2 of 2000 A and 4 of 1200 A: three sections, whatever their order
    for (const f of [
      [2000, 2000, 1200, 1200, 1200, 1200],
      [1200, 1200, 1200, 1200, 2000, 2000],
      [1200, 1200, 2000, 2000, 1200, 1200],
    ])
      expect(stacks(resolve(13800, 1200, f, 'one-main'))).toHaveLength(4);
  });
  it('put the voltage transformers of a 3000 A main beside it (p. 5.1-31, figure 5.1-20)', () => {
    const u = resolve(13800, 3000, [1200, 1200]);
    const s = u.sections!.map((x) => [x.use, x.cells[0]!.use]);
    expect(s.slice(0, 2)).toEqual([
      ['main', 'blank'],
      ['metering', 'metering'],
    ]);
    expect(s.slice(-2)).toEqual([
      ['metering', 'metering'],
      ['main', 'blank'],
    ]);
  });
  it('ask for the free space of their class (p. 5.1-35; application guide p. 5.5-14 and 5.5-20)', () => {
    const inches = (v: number) => {
      const { front, rear, side } = resolve(v, 1200, [1200]).clearance!;
      return [front, rear, side].map((x) => Math.round(x / 0.0254));
    };
    expect(inches(13800)).toEqual([70, 36, 32]);
    expect(inches(27000)).toEqual([72, 36, 32]);
    expect(inches(34500)).toEqual([84, 42, 38]);
  });
});

describe('stacked breakers of a switchboard (Schneider 2700CT1101 p. 19 and 24)', () => {
  const rows = (a: number, frames: number[], drawout: readonly string[] = []) => {
    const ctx = gear('switchboard', { v: 480, a, feeders: frames.length, frames });
    for (const id of drawout) ctx.model.nodes.get(id)!.node.params = { drawout: true };
    const u = check(switchboardSpec, ctx);
    return u.sections!.filter((s) => s.use === 'feeder').map((s) => s.cells.filter((c) => c.id));
  };
  it('are two of 1600 or 2000 A of one kind, and the board ends at 4000 A', () => {
    for (const frames of mixes([800, 1200, 1600, 2000, 2500, 3000, 4000]))
      for (const a of [3000, 5000]) {
        const drawout = frames.flatMap((_, i) => (i % 3 === 0 ? [`F${i + 1}`] : []));
        const board = Math.max(a, ...frames);
        for (const cells of rows(a, frames, drawout)) {
          const large = cells.filter((c) => c.frameA! > 1200 || drawout.includes(c.id!));
          if (!large.length) continue;
          // nothing of another kind beside a large breaker
          expect(cells).toHaveLength(large.length);
          if (large.length < 2) continue;
          expect(large).toHaveLength(2);
          expect(board).toBeLessThanOrEqual(4000);
          for (const c of large) expect(c.frameA).toBeLessThanOrEqual(2000);
          expect(new Set(large.map((c) => drawout.includes(c.id!))).size).toBe(1);
        }
      }
  });
  it('pair up where the table allows it', () => {
    expect(rows(4000, [2000, 2000, 1600]).map((c) => c.length)).toEqual([2, 1]);
    expect(rows(5000, [2000, 2000]).map((c) => c.length)).toEqual([1, 1]);
    expect(rows(4000, [2500, 2500]).map((c) => c.length)).toEqual([1, 1]);
    // a free half does not take a breaker of another family
    expect(rows(4000, [2000, 800]).map((c) => c.map((x) => x.id))).toEqual([['F1'], ['F2']]);
  });
});

describe('sections of a motor control center (ABB GET-6728 p. 33 and 34)', () => {
  const at = (a: number, frames: number[], form: Gear['form'] = 'one-main') => check(mccSpec, gear('mcc', { v: 480, a, feeders: frames.length, frames, form }));
  const inches = (v: readonly number[]) => v.map((x) => Math.round(x / 0.0254));
  it('are 30 in deep for a main of 2000 or 2500 A, and 20 in for all others (p. 33, notes 4 and 8)', () => {
    for (const a of [600, 1200, 1600]) {
      expect(inches([at(a, [100]).size[2]])).toEqual([20]);
      expect(lineupProps(at(a, [100])).depths).toBeUndefined();
    }
    for (const a of [2000, 2500]) {
      const u = at(a, [100, 400]);
      expect(inches([u.size[2]])).toEqual([30]);
      expect(inches(lineupProps(u).depths!)).toEqual([30, 20]);
      // the cables of a shallow section land on its own roof
      for (const p of u.ports.filter((x) => x.id === 'F1')) expect(p.at[2]).toBeGreaterThan(u.size[2] / 2 - 20 * 0.0254);
    }
  });
  it('have a feeder above 600 A at the top, because its cables come from above (p. 34, note 2)', () => {
    for (const frames of mixes([100, 250, 400, 600, 800, 1200]))
      for (const form of ['one-main', 'two-mains', 'no-main'] as const)
        for (const s of at(1200, frames, form).sections!) s.cells.forEach((c, i) => (c.frameA ?? 0) > 600 && expect(i, `${c.id} of ${c.frameA} A`).toBe(0));
  });
  it('leave no unit out and no gap', () => {
    for (const frames of mixes([100, 250, 400, 600, 1200, 1600]))
      for (const s of at(1600, frames).sections!) expect(Math.round(s.cells.reduce((n, c) => n + c.y1 - c.y0, 0) / 0.0254)).toBe(72);
  });
});

describe('distribution panels (Siemens section 10 p. 10-61)', () => {
  const at = (a: number, frames: number[], form: Gear['form'] = 'one-main') => check(panelboardSpec, gear('panelboard', { v: 480, a, feeders: frames.length, frames, form }));
  const inch = (v: number) => Math.round(v / 0.0254);
  const boxes = (u: ResolvedUnit) => (u.props as PanelProps).boxes.map((b) => [inch(b.space![1] - b.space![0]), inch(b.y1 - b.y0)]);
  it('have the mounting space and the box of their rating', () => {
    expect([400, 600, 800, 1200].map((a) => boxes(at(a, [225]))[0])).toEqual([
      [30, 60],
      [45, 75],
      [60, 90],
      [60, 90],
    ]);
  });
  it('grow when the breakers need more, and then get a second box', () => {
    expect(boxes(at(400, Array<number>(16).fill(225)))).toEqual([[45, 75]]);
    expect(boxes(at(800, Array<number>(40).fill(225)))).toEqual([
      [60, 90],
      [60, 90],
    ]);
  });
  it('leave 13 in above the space with a main breaker and 16 in with lugs', () => {
    const head = (form: Gear['form']) => {
      const [b] = (at(800, [225], form).props as PanelProps).boxes;
      return (b!.y1 - b!.space![1]) / 0.0254;
    };
    expect(head('one-main')).toBeCloseTo(13, 1);
    expect(head('no-main')).toBeCloseTo(15.97, 1);
  });
  it('have the breakers of a pair outside and the names between them (p. 10-4, photograph of type S5)', () => {
    const u = at(800, [225, 225]);
    const x = (id: string, part: string) => u.parts.find((p) => p.id === id && p.part === part)!.center[0];
    const row = [x('F1', 'handle'), x('F1', 'nameplate'), x('F2', 'nameplate'), x('F2', 'handle')];
    expect(row).toEqual([...row].sort((a, b) => a - b));
  });
});

describe('what instruments and lamps show', () => {
  const view = (o: Partial<Seen> = {}): Seen => ({
    lineState: 'live',
    loadState: 'live',
    position: 'closed',
    positionKnown: true,
    amps: 812,
    kw: 640,
    pct: 51,
    loadKnown: true,
    ...o,
  });
  const lamp = (o: Partial<Seen> = {}, battery = false) => {
    const v = view(o);
    return lampsLit({ supply: supplyOf(v), pos: v.position!, known: v.positionKnown }, battery);
  };
  it('a racked-out breaker has a dark trip unit and dark lamps, live bus or not', () => {
    const out = { position: 'racked-out', loadState: 'dead', amps: 0, kw: 0 } as const;
    expect(tripRows(view(out), 480)).toBeNull();
    expect(lamp(out)).toBeNull();
    expect(lamp(out, true)).toBeNull();
    // an open one on a live bus still has its supply
    expect(tripRows(view({ ...out, position: 'open' }), 480)).toEqual([
      ['0', 'A'],
      ['0', 'kW'],
      ['480', 'V'],
    ]);
  });
  it('relays, lamps and meters of medium-voltage gear outlast the line, and the meters read zero', () => {
    const parsed = parseOneLine(JSON.parse(readFileSync(new URL('../../../samples/industrial-mv.json', import.meta.url), 'utf8')));
    const store = createSession((parsed as { ok: true; doc: OneLine }).doc);
    const s = store.getState();
    const asm = [...s.model.assemblies.values()].find((a) => a.kind === 'mv-switchgear')!;
    for (const n of s.model.nodes.values()) if (n.node.type === 'utility') s.apply({ cmd: 'utility.set', id: n.node.id, on: false });
    let dead = 0;
    for (const id of asm.devices) {
      const v = store.getState().views[id]!;
      if (supplyOf(v) !== 'dead') continue;
      dead++;
      expect(batteryRows(v, 13800)).toEqual([
        ['0', 'A'],
        ['0', 'kW'],
        ['0', 'kV'],
      ]);
      expect(lampsLit({ supply: 'dead', pos: v.position!, known: true }, true)).toBe(v.position);
    }
    expect(dead).toBeGreaterThan(0);
  });
  it('nothing guesses when the feed does not know', () => {
    const unknown = { lineState: 'unknown', loadState: 'unknown' } as const;
    expect(tripRows(view(unknown), 480)).toBe('unknown');
    expect(batteryRows(view(unknown), 13800)).toBe('unknown');
    expect(lamp(unknown)).toBe('unknown');
    expect(lamp({ positionKnown: false })).toBe('unknown');
    expect(flagOf({ pos: 'open', known: false, on: 0 })).toBe('not-known');
    // a live side without a known load has volts and no amps
    expect(tripRows(view({ loadKnown: false }), 480)).toEqual([
      ['--', 'A'],
      ['--', 'kW'],
      ['480', 'V'],
    ]);
  });
});

describe('panelboard', () => {
  const alone = (rating: object | undefined, circuits: number) =>
    parse({
      schema: 'open-line-3d/1',
      id: 't',
      name: 'T',
      nodes: [
        { id: 'U', type: 'utility' },
        { id: 'P', type: 'panel', ...(rating ? { rating } : {}) },
        ...Array.from({ length: circuits }, (_, i) => ({ id: `L${i}`, type: 'load', load: 'generic' })),
      ],
      edges: [{ id: 'e', from: 'U', to: 'P' }, ...Array.from({ length: circuits }, (_, i) => ({ id: `e${i}`, from: 'P', to: `L${i}` }))],
    });
  it('is a closed door when the document has no breakers in it', () => {
    for (const [a, circuits] of [
      [undefined, 0],
      [100, 3],
      [400, 42],
      [800, 60],
      [1200, 3],
    ] as const) {
      const u = check(panelboardSpec, { model: alone(a ? { v: 208, a } : undefined, circuits), ids: ['P'] });
      const p = u.props as PanelProps;
      expect(p.style).toBe('door');
      // both makers vent the front of the 400 to 800 A boxes and leave the small one plain; at 1200 A see p. 10-61
      expect(p.vented).toBe((a ?? 0) >= 400);
    }
  });
  it('shows the breakers that the document has, within reach', () => {
    const u = check(panelboardSpec, gear('panelboard', { v: 208, a: 225, feeders: 12, frames: [20] }));
    const p = u.props as PanelProps;
    expect(p.style).toBe('open');
    expect(p.slots).toHaveLength(13);
    // NEC 404.8: no handle more than 2.0 m above the floor
    for (const s of p.slots) expect((s.y0 + s.y1) / 2).toBeLessThan(2.0);
  });
});

describe('the diagram on a bypass cabinet', () => {
  const W = 0.6;
  const H = 0.6;
  const draw = (g: Gear) => {
    const { model, ids } = gear('bypass-cabinet', g);
    return { model, m: mimic(model, ids, W, H) };
  };
  it('has one symbol for each device, inside the plate', () => {
    for (const feeders of [1, 6, 20])
      for (const form of ['one-main', 'two-mains', 'no-main'] as const) {
        const { m } = draw({ v: 480, a: 800, feeders, form });
        const want = feeders + { 'one-main': 1, 'two-mains': 3, 'no-main': 0 }[form];
        expect(new Set(m.symbols.map((s) => s.id)).size).toBe(want);
        expect(m.symbols).toHaveLength(want);
        for (const [x, y] of [...m.lines.flatMap((l) => [l.a, l.b]), ...m.symbols.map((s) => [s.x, s.y] as const)]) {
          expect(Math.abs(x)).toBeLessThan(W / 2);
          expect(Math.abs(y)).toBeLessThan(H / 2);
        }
      }
  });
  it('keeps the 12 in behind the cabinet through which it takes air', () => {
    expect(bypassCabinetSpec.clearance?.rear).toBe(0.305);
    const u = bypassCabinetSpec.resolve(gear('bypass-cabinet', { v: 480, a: 800, feeders: 4 }));
    expect((u.clearance ?? bypassCabinetSpec.clearance!).rear).toBeGreaterThanOrEqual(0.305);
  });
  it('puts what feeds a bus above it, what it feeds below, and a tie between two', () => {
    const { m } = draw({ v: 480, a: 800, feeders: 4, form: 'two-mains' });
    const at = (id: string) => m.symbols.find((s) => s.id === id)!;
    expect(at('M1').y).toBeGreaterThan(at('T').y);
    expect(at('F1').y).toBeLessThan(at('T').y);
    expect(at('M1').x).toBeLessThan(at('T').x);
    expect(at('T').x).toBeLessThan(at('M2').x);
  });
  it('draws each bus past its outermost line', () => {
    const { m } = draw({ v: 480, a: 800, feeders: 20 });
    const bar = m.lines.find((l) => l.w > 0.005)!;
    const xs = m.symbols.map((s) => s.x);
    expect(bar.a[0]).toBeLessThan(Math.min(...xs));
    expect(bar.b[0]).toBeGreaterThan(Math.max(...xs));
  });
});
