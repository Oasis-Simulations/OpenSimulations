/** What the fronts of the lineups print and light, built from a document without a browser. */
import { createElement } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseOneLine, type PlacedUnit, type UnitSpec } from '@openline3d/core';
import { Batch, type EquipmentUnit } from '@openline3d/scene-kit';
import { createSession, type Session } from '@openline3d/session';
import { listUnits } from '../../layout/src/index';
import { lvSwitchgear } from '../src/lv-switchgear';
import { mcc } from '../src/mcc';
import { mvSwitchgear } from '../src/mv-switchgear';
import { legend, namePlate } from '../src/shared/lineup/instruments';
import { Maker } from '../src/shared/lineup/maker';
import { plainCabinet } from '../src/shared/resolve';
import { Sheet } from '../src/shared/lineup/sheet';
import { fakeCanvas, painted } from './canvas';
import { mount } from './mount';

type Part = Record<string, unknown> & { id: string };
const docOf = (kind: string, nodes: Part[], wires: string[]) => {
  const edges = wires.flatMap((w) => w.split('>').flatMap((to, i, p) => (i ? [{ id: `${p[i - 1]}>${to}`, from: p[i - 1]!, to }] : [])));
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 't', name: 'T', nodes, edges, assemblies: [{ id: 'GEAR', kind }] });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
};
const inside = (id: string, type: string, more: object = {}): Part => ({ id, type, in: 'GEAR', ...more });
const source = (id: string, v = 480): Part => ({ id, type: 'utility', rating: { v } });
const load = (id: string, kw = 100): Part => ({ id, type: 'load', load: 'generic', rating: { kw, pf: 1 } });

const placed = (s: Session, spec: UnitSpec): PlacedUnit => {
  const { ctx } = listUnits(s.getState().model).find((u) => u.ctx.assembly?.id === 'GEAR')!;
  const r = spec.resolve(ctx);
  return { ...r, key: 'GEAR', assembly: 'GEAR', ids: ctx.ids, kind: spec.kind, tag: 'GEAR', pos: [0, 0, 0], rotY: 0 } as unknown as PlacedUnit;
};
const show = (s: Session, { spec, Model }: EquipmentUnit) => mount(s, () => createElement(Model, { unit: placed(s, spec) }));

beforeAll(fakeCanvas);

describe('a lineup in a mounted room', () => {
  const plant = (name: string, kw = 1000) =>
    docOf(
      'lv-switchgear',
      [source('U'), inside('M', 'breaker', { role: 'main', rating: { a: 1600 } }), inside('B', 'bus'), inside('F', 'breaker', { name, rating: { a: 1600 } }), load('L', kw)],
      ['U>M>B>F>L'],
    );
  it('prints the names of a document that is loaded over it', async () => {
    const s = createSession(plant('First'));
    const room = await show(s, lvSwitchgear);
    expect(painted).toContain('FIRST');
    painted.length = 0;
    await room.change(() => s.getState().load(plant('Second')));
    await room.draw();
    expect(painted).toContain('SECOND');
    expect(painted).not.toContain('FIRST');
    await room.end();
  });
  it('keeps its parts when the next document does not have it, until the room is laid out again', async () => {
    const s = createSession(plant('First'));
    const room = await show(s, lvSwitchgear);
    painted.length = 0;
    await room.change(() => s.getState().load(docOf('lv-switchgear', [source('U'), inside('B', 'bus')], ['U>B'])));
    expect(painted).not.toContain('FIRST');
    await room.end();
  });
  it('draws its screens again for one ampere', async () => {
    const s = createSession(plant('First'));
    const room = await show(s, lvSwitchgear);
    expect(painted).toContain('1,203');
    painted.length = 0;
    await room.change(() => expect(s.getState().apply({ cmd: 'load.set', id: 'L', kw: 1001 }).ok).toBe(true));
    expect(painted).toContain('1,204');
    await room.end();
  });
});

describe('the front of tall medium-voltage gear', () => {
  it('has no relay and no lamps for a transformer', async () => {
    const s = createSession(
      docOf('mv-switchgear', [source('U', 27000), inside('B', 'bus'), inside('T', 'transformer', { rating: { kva: 500, v: 27000, vSecondary: 480 } }), load('L')], ['U>B>T>L']),
    );
    painted.length = 0;
    const room = await show(s, mvSwitchgear);
    expect(painted).toContain('CONTROL');
    expect(painted).not.toContain('TRIP    CLOSE');
    await room.end();
  });
});

describe('plates', () => {
  it('of incoming lugs name the supply of their own bus', async () => {
    const s = createSession(
      docOf(
        'mcc',
        [source('U'), source('V'), ...['1', '2'].flatMap((n) => [inside(`B${n}`, 'bus'), inside(`F${n}`, 'breaker', { rating: { a: 100 } }), load(`L${n}`, 5)])],
        ['U>B1>F1>L1', 'V>B2>F2>L2'],
      ),
    );
    painted.length = 0;
    const room = await show(s, mcc);
    expect(painted.filter((t) => /^FED FROM .$/.test(t)).sort()).toEqual(['FED FROM U', 'FED FROM V']);
    await room.end();
  });
  it('of two buses stay over their own bus, clear of each other and of the title', () => {
    for (const a of [1600, 5000]) {
      const s = createSession(
        docOf(
          'lv-switchgear',
          ['1', '2'].flatMap((n) => [source(`U${n}`), inside(`M${n}`, 'breaker', { role: 'main', rating: { a } }), inside(`B${n}`, 'bus', { rating: { a } })]),
          ['U1>M1>B1', 'U2>M2>B2'],
        ),
      );
      const m = new Maker(placed(s, lvSwitchgear.spec), s.getState().model);
      const put = vi.spyOn(m.tags, 'put');
      m.title('SWITCHGEAR', m.p.xs[0]! + m.sections[0]!.width / 2, 2, 0.4);
      m.busPlates(2);
      const spans = put.mock.calls.map(([, key, w, , , pos]) => ({ key, x0: pos[0] - w / 2, x1: pos[0] + w / 2 }));
      const title = spans.shift()!;
      expect(spans.some((p) => p.key.includes('"B2"'))).toBe(true);
      for (const [i, p] of spans.entries()) {
        const bus = m.p.buses.find((b) => p.key.includes(`"${b.id}"`))!;
        expect(p.x0).toBeGreaterThanOrEqual(Math.max(bus.x0, title.x1, ...spans.slice(0, i).map((q) => q.x1)));
        expect(p.x1).toBeLessThanOrEqual(bus.x1);
      }
    }
  });
  it('with other words or other colours have a tile of their own', () => {
    const tags = new Sheet(1000);
    const tiles = vi.spyOn(tags, 'tile');
    const b = new Batch();
    namePlate(b, tags, ['A|B', 'C'], 0.2, 0.05, [0, 0, 0]);
    namePlate(b, tags, ['A', 'B|C'], 0.2, 0.05, [0, 0, 0]);
    namePlate(b, tags, ['A', 'B|C'], 0.2, 0.05, [0, 0, 0], { fg: '#ff0000' });
    legend(b, tags, 'A', 0.1, 0.02, [0, 0, 0]);
    legend(b, tags, 'A', 0.1, 0.02, [0, 0, 0], undefined, '#ff0000');
    legend(b, tags, 'A', 0.1, 0.02, [0, 0, 0]);
    expect(new Set(tiles.mock.results.map((r) => r.value)).size).toBe(5);
  });
});

it('the ports of a plain cabinet stay between its sides and apart', () => {
  const ids = Array.from({ length: 20 }, (_, i) => `N${i}`);
  const { ports } = plainCabinet({ ids, assembly: { id: 'A' } } as never, [1, 2, 0.5]);
  const xs = ports.map((p) => p.at[0]);
  expect(Math.max(...xs.map(Math.abs))).toBeLessThan(0.5);
  expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  expect(new Set(xs.map((x) => x.toFixed(4))).size).toBe(40);
});
