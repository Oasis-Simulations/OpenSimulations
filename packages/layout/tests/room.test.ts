import { describe, expect, it } from 'vitest';
import type { Catalog, OneLineInput, RoomPlan, UnitContext, UnitSpec } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom, planSvg } from '../src/index';
import { big, CASES, Draft, european, hospital, mainTieMain, modelOf, named, oddCatalog, radial, sample, twoN } from './room-cases';
import { box, checkClearance, checkDoors, checkRoutes, checkSpace, checkUnits, checkWalk, clearancesOf } from './room-check';
import { SAMPLES } from '../../core/tests/helpers';
import { busy, SLOW } from '../../../tools/testing/pace';

const problems = (doc: OneLineInput, catalog = openCatalog) => {
  const m = modelOf(doc);
  const p = compileRoom(m, catalog);
  const need = clearancesOf(m, catalog);
  return [...checkUnits(p, m), ...checkSpace(p, need), ...checkClearance(p, need), ...checkDoors(p), ...checkWalk(p), ...checkRoutes(p, m)];
};

describe('every one-line gives a room that works', () => {
  it.each(CASES)('%s, open catalogue', (_name, doc) => expect(problems(doc())).toEqual([]));
  for (const seed of [1, 2, 3, 5]) it.each(CASES)(`%s, odd sizes ${seed}`, (_name, doc) => expect(problems(doc(), oddCatalog(seed))).toEqual([]));
});

/** The open catalogue with units that ask for more room than any of them does today, floor and wall units alike. */
const roomy = (rear: number, side: number): Catalog =>
  Object.fromEntries(
    Object.entries(openCatalog).map(([k, s]) => {
      const more = (c: UnitSpec['clearance']) => ({ ...c, rear: Math.max(c.rear, rear), side: Math.max(c.side, side) });
      return [
        k,
        {
          ...s,
          clearance: more(s.clearance),
          resolve: (ctx: UnitContext) => {
            const r = s.resolve(ctx);
            return r.clearance ? { ...r, clearance: more(r.clearance) } : r;
          },
        },
      ];
    }),
  );
describe('what a unit asks for behind and beside itself is kept', () => {
  for (const [rear, side] of [
    [0.127, 0.1],
    [0.305, 0.3],
    [0.61, 0.95],
  ] as const)
    it.each(CASES)(`%s, ${rear} m behind and ${side} m beside`, (_name, doc) => expect(problems(doc(), roomy(rear, side))).toEqual([]));
});

/** A shuffle that is the same on every run. */
function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = [...list];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The connections in another order. Feeds into one item that name no port keep their own order,
 * because that order says which of them is feed A.
 */
function mixedEdges(edges: OneLineInput['edges'], seed: number): OneLineInput['edges'] {
  const plain = new Map<string, OneLineInput['edges']>();
  for (const e of edges) if (!e.port) plain.set(e.to, [...(plain.get(e.to) ?? []), e]);
  return shuffled(edges, seed).map((e) => (e.port ? e : plain.get(e.to)!.shift()!));
}

describe('the same one-line gives the same room', () => {
  it.each(CASES)('%s', (_name, make) => {
    const doc = make();
    const first = JSON.stringify(compileRoom(modelOf(doc), openCatalog));
    expect(JSON.stringify(compileRoom(modelOf(doc), openCatalog))).toBe(first);
    const mixed = { ...doc, nodes: shuffled(doc.nodes, 11), edges: mixedEdges(doc.edges, 5), assemblies: shuffled(doc.assemblies ?? [], 3) };
    expect(JSON.stringify(compileRoom(modelOf(mixed), openCatalog))).toBe(first);
  });
});

const plan = (doc: OneLineInput) => compileRoom(modelOf(doc), openCatalog);
const room = (p: RoomPlan, unit: string) => p.rooms.find((r) => r.id === p.units.find((u) => u.key === unit)!.room)!;

describe('the data hall sample', () => {
  const p = plan(sample('data-hall-2n'));
  it('keeps A and B gear in rooms of their own', () => {
    for (const s of ['A', 'B']) for (const u of ['MSB', 'GSB', 'USB', 'MBC', 'MDP', 'ATS1', 'UPS', 'BAT']) expect(room(p, `${u}-${s}`).side).toBe(s);
    expect(room(p, 'MSB-A').id).not.toBe(room(p, 'MSB-B').id);
    expect(p.doors.filter((d) => d.between.includes(room(p, 'MSB-A').id) && d.between.includes(room(p, 'MSB-B').id))).toEqual([]);
  });
  it('has the rooms a data centre has', () => {
    expect([...new Set(p.rooms.map((r) => r.use))].sort()).toEqual(['corridor', 'data-hall', 'electrical-room', 'generator-yard', 'mechanical', 'utility-yard']);
    for (const u of ['PDU1-A', 'RPP2-B', 'CRAH1-A', 'ROW3']) expect(room(p, u).use).toBe('data-hall');
    for (const u of ['CH-A', 'CHWP-B']) expect(room(p, u).use).toBe('mechanical');
  });
  it('sets rack rows front to front with a cold aisle of 1.2 m or more', () => {
    const rows = [1, 2, 3, 4].map((r) => p.units.find((u) => u.key === `ROW${r}`)!);
    for (const a of rows)
      for (const b of rows) {
        const [ra, rb] = [box(a), box(b)];
        if (a === b || ra[0] >= rb[2] || rb[0] >= ra[2] || ra[3] > rb[1]) continue;
        const between = rows.some((c) => c !== a && c !== b && box(c)[1] > ra[3] && box(c)[3] < rb[1] && box(c)[0] < ra[2] && box(c)[2] > ra[0]);
        if (between) continue;
        expect(Math.abs(a.rotY - b.rotY)).toBeCloseTo(Math.PI, 5);
        expect(rb[1] - ra[3]).toBeGreaterThanOrEqual(1.19);
      }
  });
  it('gives large gear an entrance at each end of its room', () => {
    for (const s of ['A', 'B']) {
      const r = room(p, `MSB-${s}`);
      const doors = p.doors.filter((d) => d.between.includes(r.id));
      expect(doors.length).toBeGreaterThanOrEqual(2);
      const mid = (r.rect[0] + r.rect[2]) / 2;
      expect(new Set(doors.map((d) => Math.sign(d.at[0] - mid))).size).toBe(2);
    }
  });
  it('runs A and B on separate trays', () => {
    const m = modelOf(sample('data-hall-2n'));
    const at = (s: string) =>
      new Set(p.routes.filter((r) => r.kind === 'tray' && m.nodes.get(m.edges.get(r.edge)!.from)!.side === s).map((r) => Math.max(...r.pts.map((q) => q[1]))));
    expect([...at('A')].filter((y) => at('B').has(y))).toEqual([]);
  });
  it('starts in the room of the main gear, with that gear in sight', () => {
    const [x, y, z] = p.start.eye;
    expect(y).toBe(1.65);
    const r = p.rooms.find((q) => x > q.rect[0] && x < q.rect[2] && z > q.rect[1] && z < q.rect[3])!;
    expect(r.use).toBe('electrical-room');
    expect(Math.hypot(p.start.at[0] - x, p.start.at[2] - z)).toBeLessThan(9);
  });
});

describe('rooms by size and by name', () => {
  it('gives a small service one modest building', () => {
    const p = plan(sample('commercial-service'));
    const inside = p.rooms.filter((r) => !r.outdoor);
    expect(inside.length).toBeLessThanOrEqual(2);
    expect(inside.reduce((n, r) => n + (r.rect[2] - r.rect[0]) * (r.rect[3] - r.rect[1]), 0)).toBeLessThan(80);
    expect(p.rooms.find((r) => r.id === p.units.find((u) => u.key === 'GEN-1')!.room)!.outdoor).toBe(true);
  });
  it('puts medium-voltage gear in a room of its own', () => {
    const p = plan(sample('industrial-mv'));
    expect(room(p, 'MVS').use).toBe('mv-room');
    expect(room(p, 'USS').use).toBe('electrical-room');
    expect(p.clear.find((c) => c.unit === 'MVS' && c.face === 'front')!.rule).toMatch(/110\.34/);
    expect(p.clear.find((c) => c.unit === 'MVS' && c.face === 'rear')!.depth).toBeGreaterThanOrEqual(1.52);
  });
  it.each([
    ['industrial-mv', sample('industrial-mv'), ['TX-1', 'USS', 'TX-2']],
    ['a main-tie-main', mainTieMain(), ['T1', 'SWGR', 'T2']],
  ] as const)('stands a lineup with two mains between its two transformers in %s', (_name, doc, ids) => {
    const p = plan(doc);
    const [a, gear, b] = ids.map((id) => p.units.find((u) => u.key === id)!);
    // one row: the same way round, side by side, with the lineup in the middle
    for (const t of [a!, b!]) {
      expect(t.rotY).toBeCloseTo(gear!.rotY, 5);
      expect(room(p, t.key).id).toBe(room(p, gear!.key).id);
      const way = Math.abs(t.pos[0] - gear!.pos[0]) - (t.size[0] + gear!.size[0]) / 2;
      expect(way).toBeLessThan(1);
    }
    expect((a!.pos[0] - gear!.pos[0]) * (b!.pos[0] - gear!.pos[0])).toBeLessThan(0);
  });
  it('follows the room names of the drawing', () => {
    const p = plan(named());
    expect(room(p, 'LP1').name).toBe('Boiler room');
    expect(room(p, 'L2').id).toBe(room(p, 'L1').id);
    expect(room(p, 'MSB').name).toBe('Main electrical');
    expect(room(p, 'T1').outdoor).toBe(false);
    expect(room(p, 'UTIL').outdoor).toBe(true);
    expect(p.notes.some((n) => n.severity === 'warning' && n.units.includes('T1'))).toBe(true);
  });
  it('uses a UPS room when a side has more than one UPS', () => {
    expect(plan(twoN(3)).rooms.filter((r) => r.use === 'ups-room').length).toBe(2);
  });
});

/** Switches of 30 A on a wall, each in the room that is named for it. */
const switches = (...rooms: (string | undefined)[]) => {
  const s = new Draft('switches');
  rooms.forEach((room, i) => s.node(`S${i}`, 'switch', { rating: { v: 480, a: 30 }, ...(room ? { room } : {}) }));
  return s;
};
const dry = { rating: { v: 480, vSecondary: 208, kva: 500 } };
/** Two dry transformers on each of two sides. */
const twoSides = (room?: string) => {
  const s = new Draft('two-sides');
  for (const side of ['A', 'B']) for (const i of [1, 2]) s.node(`T${i}-${side}`, 'transformer', { ...dry, side, ...(room ? { room } : {}) });
  return s.doc();
};
/** The open catalogue, with something else in the resolved units of one kind. */
const changed = (kind: string, more: (ctx: UnitContext, c: UnitSpec['clearance']) => UnitSpec['clearance']): Catalog => {
  const spec = openCatalog[kind]!;
  return {
    ...openCatalog,
    [kind]: {
      ...spec,
      resolve: (ctx: UnitContext) => {
        const r = spec.resolve(ctx);
        return { ...r, clearance: more(ctx, r.clearance ?? spec.clearance) };
      },
    },
  };
};

describe('plants that are put together in another way', () => {
  it.each([
    ['both transformers', ['TA', 'TB']],
    ['one transformer', ['TA', 'TC']],
  ])('keeps two lineups with two mains that share %s', (_name, second) => {
    const s = new Draft('shared');
    for (const [id, side] of [
      ['TA', 'A'],
      ['TB', 'B'],
      ['TC', 'B'],
    ] as const)
      if (id !== 'TC' || second.includes('TC')) s.node(id, 'transformer', { ...dry, side });
    for (const [i, feeds] of [['TA', 'TB'], second].entries()) {
      s.assemblies.push({ id: `SB${i}`, kind: 'switchboard', rating: { v: 208, a: 1200 } });
      feeds.forEach((t, k) => {
        s.node(`BUS${i}${k}`, 'bus', { in: `SB${i}`, side: 'AB'[k]!, rating: { v: 208, a: 1200 } });
        s.run(t, `BUS${i}${k}`);
      });
    }
    expect(problems(s.doc())).toEqual([]);
  });
  it('finds a length for units of which one asks for far more beside it than the others', () => {
    const s = new Draft('wide-middle');
    for (const id of ['A', 'B', 'C']) s.node(id, 'transformer', dry);
    expect(
      problems(
        s.doc(),
        changed('dry-transformer', (ctx, c) => ({ ...c, side: ctx.ids[0] === 'B' ? 4 : 0.2 })),
      ),
    ).toEqual([]);
  });
  it('keeps the least space in front of a unit to the millimetre', () => {
    const p = compileRoom(
      modelOf(switches(undefined).doc()),
      changed('disconnect', (_ctx, c) => ({ ...c, front: 1.08 })),
    );
    expect(p.clear.find((c) => c.unit === 'S0' && c.face === 'front')!.depth).toBe(1.08);
  });
  it('tells a room that the drawing calls a corridor from the corridor of the building', () => {
    const doc = switches('Corridor', 'B', 'C', 'Corridor 2').doc();
    expect(problems(doc)).toEqual([]);
    expect(room(plan(doc), 'S0').name).toBe('Corridor');
  });
});

describe('the strip on the roof', () => {
  const rooftop = (below: number, above: number) => {
    const s = switches(...Array.from({ length: below + above }, () => undefined));
    s.nodes.slice(below).forEach((n) => (n.params = { where: 'roof' }));
    return s.doc();
  };
  it.each([
    [1, 12],
    [6, 17],
    [1, 25],
  ])('gives way when the building of %i units is too small for the %i on it, with a note', (below, above) => {
    const doc = rooftop(below, above);
    expect(problems(doc)).toEqual([]);
    const { notes, rooms } = plan(doc);
    expect(rooms.filter((r) => r.outdoor)).toEqual([]);
    expect(notes.find((n) => n.id === 'roof-units-below')!.units).toHaveLength(above);
  });
  it('stays one strip, however many units it holds', () => {
    const doc = twoN(6);
    for (let i = 0; i < 26; i++) doc.nodes.push({ id: `RT${i}`, type: 'switch', rating: { v: 480, a: 30 }, params: { where: 'roof' } });
    expect(problems(doc)).toEqual([]);
    const p = plan(doc);
    expect(new Set(p.units.filter((u) => u.key.startsWith('RT')).map((u) => u.room))).toEqual(new Set(['roof']));
  });
});

describe('two sides', () => {
  it('have a wall without a door between their rooms', () => {
    const p = plan(twoSides());
    expect(problems(twoSides())).toEqual([]);
    expect(p.rooms.map((r) => r.side)).toEqual(['A', 'B']);
    expect(p.doors.filter((d) => !d.between.includes(null))).toEqual([]);
    expect(p.notes.some((n) => n.id === 'side-wall')).toBe(true);
  });
  it('have no wall between them in a room that the drawing names for both', () => {
    const p = plan(twoSides('Common'));
    expect(p.rooms).toHaveLength(1);
    expect(p.notes.filter((n) => n.id === 'side-wall')).toEqual([]);
  });
  it('leave the door between two ordinary rooms where it is', () => {
    expect(plan(switches('X', 'Y').doc()).doors.filter((d) => !d.between.includes(null))).toHaveLength(1);
  });
  it('have trays at heights of their own, four sides as well', () => {
    const s = new Draft('four');
    for (const side of ['A', 'B', 'C', 'D']) {
      for (const k of [1, 2]) s.node(`${side}${k}`, 'switch', { side, rating: { v: 480, a: 30 } });
      s.run(`${side}1`, `${side}2`);
    }
    expect(problems(s.doc())).toEqual([]);
    const tops = plan(s.doc()).routes.map((r) => Math.max(...r.pts.map((q) => q[1])));
    expect(new Set(tops).size).toBe(4);
  });
});

describe('busways', () => {
  it.each([
    ['the room next door', ['X', 'Y']],
    ['a room across the corridor', ['X', 'Y', 'Z', 'W']],
  ])('go to %s when the drawing asks for one', (_name, rooms) => {
    const s = switches(...rooms, ...rooms);
    for (let i = 1; i < rooms.length; i++) s.edges.push({ id: `B${i}`, from: 'S0', to: `S${i}`, kind: 'busway' });
    s.edges.push({ id: 'IN', from: 'S0', to: `S${rooms.length}`, kind: 'busway' }, { id: 'T', from: 'S1', to: `S${rooms.length}` });
    expect(problems(s.doc())).toEqual([]);
    const p = plan(s.doc());
    expect(p.routes.filter((r) => r.kind === 'busway').map((r) => r.edge)).toEqual([...rooms.slice(1).map((_, i) => `B${i + 1}`), 'IN']);
    expect(p.routes.find((r) => r.edge === 'T')!.kind).toBe('tray');
  });
  it('come without being asked for only when both ends are known to carry 3000 A', () => {
    const kind = (a?: number) => {
      const s = new Draft('amps');
      s.lineup('ONE', 'switchboard', 480, 4000);
      s.assemblies.push({ id: 'TWO', kind: 'switchboard' });
      s.node('TWO-BUS', 'bus', { in: 'TWO', rating: { v: 480, ...(a ? { a } : {}) } });
      s.run('ONE-BUS', 'TWO-BUS');
      return plan(s.doc()).routes[0]!.kind;
    };
    expect([kind(), kind(2500), kind(4000)]).toEqual(['tray', 'tray', 'busway']);
  });
});

describe('what the notes say', () => {
  const notes = (doc: OneLineInput) => compileRoom(modelOf(doc), openCatalog).notes;
  const note = (doc: OneLineInput, id: string) => notes(doc).filter((n) => n.id === id);
  it('names a normal and an emergency lineup that stand in one room', () => {
    const p = plan(hospital());
    expect(room(p, 'EMSB').id).toBe(room(p, 'MSB').id);
    const [n, ...more] = note(hospital(), 'normal-with-emergency');
    expect(more).toEqual([]);
    expect(n!.units).toEqual(['MSB', 'EMSB']);
    expect(n!.text).toMatch(/MSB.*EMSB.*separate room.*NFPA 110.*Check/s);
    expect(note(sample('data-hall-2n'), 'normal-with-emergency').map((q) => q.units)).toEqual([
      ['MSB-A', 'GSB-A'],
      ['MSB-B', 'GSB-B'],
    ]);
  });
  it('says nothing of the kind when the drawing gives them rooms of their own, or when there is no such lineup', () => {
    const doc = hospital();
    doc.assemblies!.find((a) => a.id === 'EMSB')!.room = 'Emergency electrical room';
    for (const d of [doc, radial(8), mainTieMain(), sample('industrial-mv'), sample('server-room')]) expect(note(d, 'normal-with-emergency')).toEqual([]);
  });
  it('says that US rules were used when the plant is somewhere else', () => {
    const [n] = notes(european());
    expect([n!.id, n!.severity]).toEqual(['other-country', 'warning']);
    expect(n!.text).toMatch(/50 Hz and 400 V and 20000 V.*US rules.*Local rules differ/s);
    const uk = radial(3);
    uk.hz = 50;
    expect(note(uk, 'other-country').length).toBe(1);
    // 400 V alone is enough, and 415 V when nothing else in the document is from the US
    for (const v of [400, 415, 11000])
      expect(note({ ...radial(0), nodes: [{ id: 'P', type: 'panel', rating: { v } }], edges: [], assemblies: [] }, 'other-country').length).toBe(1);
  });
  it('leaves a US plant alone', () => {
    for (const [, doc] of CASES) if (doc().id !== 'european') expect(note(doc(), 'other-country')).toEqual([]);
  });
});

describe('the way out of a data hall', () => {
  it.each([
    ['4 UPS a side', twoN(4)],
    ['6 UPS a side', twoN(6)],
    ['a corridor on either side of it', big()],
  ])('has doors on two walls with %s', (_name, doc) => {
    const p = plan(doc);
    const hall = p.rooms.find((r) => r.use === 'data-hall')!;
    expect(new Set(p.doors.filter((d) => d.between.includes(hall.id)).map((d) => `${d.along}${d.at[d.along === 'x' ? 1 : 0]}`)).size).toBeGreaterThanOrEqual(2);
  });
});

describe('plan drawing', () => {
  it('is well formed, and names every unit', () => {
    for (const id of SAMPLES) {
      const p = plan(sample(id));
      const svg = planSvg(p);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
      for (const u of p.units) expect(svg).toContain(`data-unit="${u.key}"`);
      expect((svg.match(/<g[ >]/g) ?? []).length).toBe((svg.match(/<\/g>/g) ?? []).length);
    }
  });
});

describe('speed', () => {
  const time = (doc: OneLineInput) => {
    const m = modelOf(doc);
    compileRoom(m, openCatalog);
    const runs = [0, 1, 2, 3, 4].map(() => {
      const t = busy();
      compileRoom(m, openCatalog);
      return busy() - t;
    });
    return Math.min(...runs);
  };
  it('compiles the data hall in under 50 ms', () => expect(time(sample('data-hall-2n'))).toBeLessThan(50 * SLOW));
  it('compiles about 400 nodes in under 500 ms', () => {
    expect(modelOf(big()).nodes.size).toBeGreaterThanOrEqual(350);
    expect(time(big())).toBeLessThan(500 * SLOW);
  });
});
