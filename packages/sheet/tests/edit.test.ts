import { buildModel, NODE_TYPES, parseOneLine, type OneLine } from '@openline3d/core';
import { layoutSheet, windingsOf, wrap } from '@openline3d/layout';
import { describe, expect, it } from 'vitest';
import * as edit from '../src/edit';
import { chevrons } from '../src/marks';
import { load } from './samples';

const hall = edit.placed(load('data-hall-2n'));
const plant = edit.placed(load('industrial-mv'));
const ok = (doc: OneLine) => {
  const r = parseOneLine(JSON.parse(JSON.stringify(doc)));
  expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  expect(() => buildModel(doc)).not.toThrow();
  return doc;
};
const node = (doc: OneLine, id: string) => doc.nodes.find((n) => n.id === id)!;
const joined = (r: edit.Joined) => {
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('positions', () => {
  it('gives every item one and keeps those that are there', () => {
    expect(hall.nodes.every((n) => n.pos)).toBe(true);
    const some = { ...plant, nodes: plant.nodes.map((n, i) => (i % 7 ? n : { ...n, pos: undefined })) };
    const full = edit.placed(some);
    expect(full.nodes.every((n) => n.pos)).toBe(true);
    expect(full.nodes[1]!.pos).toEqual(plant.nodes[1]!.pos);
    ok(edit.placed(JSON.parse(JSON.stringify(some)) as OneLine));
  });
  it('are then what the live sheet draws', () => {
    expect(layoutSheet(buildModel(plant)).source).toBe('drawing');
  });
  it('move and line up', () => {
    const ids = new Set(['MC21', 'MC22']);
    const m = edit.moveNodes(plant, ids, 7, -3);
    expect(node(m, 'MC21').pos!.x - node(plant, 'MC21').pos!.x).toBe(7);
    expect(node(m, 'MC23')).toBe(node(plant, 'MC23'));
    const l = edit.lineUp(edit.moveNodes(plant, new Set(['MC21']), 0, 30), ids, 'y');
    expect(node(l, 'MC21').pos!.y).toBe(node(l, 'MC22').pos!.y);
  });
});

describe('adding and connecting', () => {
  it('adds every type with an id of its own', () => {
    let doc = plant;
    for (const t of [...NODE_TYPES, ...NODE_TYPES]) doc = edit.addNode(doc, t, { x: 0, y: 0 }, 60).doc;
    ok(doc);
    expect(new Set(doc.nodes.map((n) => n.id)).size).toBe(plant.nodes.length + 2 * NODE_TYPES.length);
  });
  it('puts sources on the supply side and loads on the load side, whichever came first', () => {
    const g = edit.addNode(plant, 'generator', { x: 0, y: 0 }, 60);
    const c = edit.addNode(g.doc, 'breaker', { x: 0, y: 90 }, 60);
    const r = joined(edit.connect(c.doc, c.id, g.id));
    expect(r.doc.edges.at(-1)).toMatchObject({ from: g.id, to: c.id });
    ok(r.doc);
  });
  it('gives a transfer switch and a UPS their inputs in turn, and refuses one too many', () => {
    let doc = plant;
    const add = (t: 'ats' | 'breaker' | 'ups' | 'battery') => {
      const a = edit.addNode(doc, t, { x: 0, y: 0 }, 60);
      doc = a.doc;
      return a.id;
    };
    const [ats, a, b, c] = [add('ats'), add('breaker'), add('breaker'), add('breaker')];
    doc = joined(edit.connect(doc, a, ats, 'emergency')).doc;
    doc = joined(edit.connect(doc, b, ats)).doc;
    expect(doc.edges.slice(-2).map((e) => e.port)).toEqual(['emergency', 'normal']);
    expect(edit.connect(doc, c, ats)).toMatchObject({ ok: false });
    const [ups, bat] = [add('ups'), add('battery')];
    doc = joined(edit.connect(doc, a, ups)).doc;
    doc = joined(edit.connect(doc, bat, ups)).doc;
    expect(doc.edges.slice(-2).map((e) => e.port)).toEqual(['input', 'dc']);
    ok(doc);
  });
  it('names the feeds of a load once it has two', () => {
    const a = edit.addNode(plant, 'load', { x: 0, y: 0 }, 60);
    let doc = joined(edit.connect(a.doc, 'MC21', a.id)).doc;
    expect(doc.edges.at(-1)!.port).toBeUndefined();
    doc = joined(edit.connect(doc, 'MC22', a.id)).doc;
    expect(doc.edges.at(-1)!.port).toBe('feedB');
    expect(buildModel(ok(doc)).terminals.get(a.id)).toHaveLength(2);
  });
  it('takes an input for used where the model lands a wire that names none', () => {
    const own = { ...plant, edges: plant.edges.filter((e) => e.from !== 'MC21' && e.from !== 'MC22') };
    for (const [type, ports] of [
      ['ats', ['normal', 'emergency']],
      ['sts', ['s1', 's2']],
      ['ups', ['input', 'bypass']],
    ] as const) {
      const t = edit.addNode(own, type, { x: 0, y: 0 }, 60);
      const bare = { ...t.doc, edges: [...t.doc.edges, { id: 'x', from: 'MC21', to: t.id }] };
      expect(joined(edit.connect(bare, 'MC22', t.id)).doc.edges.at(-1)!.port).toBe(ports[1]);
      const full = { ...bare, edges: [...bare.edges, { id: 'y', from: 'MC22', to: t.id }] };
      expect(edit.connect(full, 'MC23', t.id)).toMatchObject({ ok: false });
      expect(edit.connect(full, 'MC23', t.id, ports[0])).toMatchObject({ ok: false });
    }
  });
  it('gives a wire to a UPS the input that the model finds for it, however far the battery is', () => {
    let doc = plant;
    const add = (t: 'ups' | 'battery' | 'breaker' | 'bus') => {
      const a = edit.addNode(doc, t, { x: 0, y: 0 }, 60);
      doc = a.doc;
      return a.id;
    };
    const [bat, x, bus, y, ups] = [add('battery'), add('breaker'), add('bus'), add('breaker'), add('ups')];
    for (const [a, b] of [
      [bat, x],
      [x, bus],
      [bus, y],
    ] as const)
      doc = joined(edit.connect(doc, a, b)).doc;
    const port = (from: string, given?: 'input') => joined(edit.connect(doc, from, ups, given)).doc.edges.at(-1)!.port;
    expect(port(y)).toBe('dc');
    expect(port(y, 'input')).toBe('input');
    expect(port('MC21')).toBe('input');
  });
  it('gives no wire, item or lineup an id that one of the others has', () => {
    const has = (doc: OneLine) => [...doc.nodes, ...doc.assemblies, ...doc.edges].map((x) => x.id);
    let doc: OneLine = { ...plant, nodes: [...plant.nodes, { id: 'W-1', type: 'breaker', pos: { x: 0, y: 0 } }] };
    doc = joined(edit.connect(doc, 'MC21', 'W-1')).doc;
    doc = { ...doc, edges: doc.edges.map((e, i) => ({ ...e, id: ['CB-1', 'LINEUP-1'][i] ?? e.id })) };
    doc = edit.addNode(doc, 'breaker', { x: 0, y: 0 }, 60).doc;
    doc = edit.newLineup(doc, new Set(['W-1'])).doc;
    expect(new Set(has(doc)).size).toBe(has(doc).length);
  });
  it('refuses a wire to an item that was removed in the meantime', () => {
    expect(edit.connect(plant, 'gone', 'LF11')).toMatchObject({ ok: false });
    expect(edit.connect(plant, 'LF11', 'gone')).toMatchObject({ ok: false });
  });
  it('refuses a second wire between the same two, a loop and source to source', () => {
    const e = plant.edges[0]!;
    expect(edit.connect(plant, e.from, e.to).ok).toBe(false);
    expect(edit.connect(plant, e.to, e.from).ok).toBe(false);
    expect(edit.connect(plant, e.to, e.to).ok).toBe(false);
    expect(edit.connect(plant, 'UTIL-1', 'UTIL-2').ok).toBe(false);
  });
  it('swaps the ends of a wire, but not of a source or a load', () => {
    const e = plant.edges.find((x) => x.from === '52-T' || x.to === '52-T')!;
    const r = joined(edit.turnEdge(plant, e.id));
    expect(r.doc.edges.find((x) => x.id === e.id)).toMatchObject({ from: e.to, to: e.from });
    ok(r.doc);
    expect(edit.turnEdge(plant, plant.edges.find((x) => x.from === 'UTIL-1')!.id).ok).toBe(false);
  });
});

describe('removing', () => {
  it('leaves a valid document whatever goes', () => {
    for (const doc of [hall, plant])
      for (const n of doc.nodes) {
        const r = edit.removeItems(doc, new Set([n.id]));
        expect(r.nodes).toHaveLength(doc.nodes.length - 1);
        expect(parseOneLine(r).ok).toBe(true);
      }
  });
  it('drops lineups that lost all their devices, and keeps the last item', () => {
    const a = plant.assemblies[0]!;
    const r = ok(edit.removeItems(plant, new Set(plant.nodes.filter((n) => n.in === a.id).map((n) => n.id))));
    expect(r.assemblies.some((x) => x.id === a.id)).toBe(false);
    expect(edit.removeItems(plant, new Set(plant.nodes.map((n) => n.id)))).toBe(plant);
  });
});

describe('fields', () => {
  it('sets and clears ratings', () => {
    const ids = new Set(['LF11']);
    const a = edit.patchNodes(plant, ids, { rating: { a: 1600, v: 480 } });
    expect(node(a, 'LF11').rating).toMatchObject({ a: 1600, v: 480 });
    const b = ok(edit.patchNodes(a, ids, { rating: { a: undefined, v: undefined, poles: undefined } }));
    expect(node(b, 'LF11').rating?.a).toBeUndefined();
  });
  it('sets and clears the windings of several transformers and keeps what else is known of each', () => {
    const ids = new Set(['TX-1', 'TX-2']);
    const given = [...ids].map((id) => node(plant, id).params);
    expect(given.every((p) => p?.indoor === true)).toBe(true);
    const a = edit.setWindings(plant, ids, 'delta-delta');
    expect([...ids].map((id) => node(a, id).params)).toEqual(given.map((p) => ({ ...p, windings: 'delta-delta' })));
    const b = edit.setWindings(a, ids, undefined);
    expect([...ids].map((id) => node(b, id).params)).toEqual(given.map((p) => Object.fromEntries(Object.entries(p!).filter(([k]) => k !== 'windings'))));
  });
  it('says why a device that a rule names stays one that opens and closes', () => {
    expect(edit.typeKept(plant, '52-T', 'bus')).toMatch(/interlock .* and automation .*breaker, a switch or a fuse/);
    expect(edit.typeKept(plant, '52-T', 'switch')).toBeNull();
    expect(edit.typeKept(plant, 'LF11', 'bus')).toBeNull();
  });
  it('changes any type to any other', () => {
    for (const t of NODE_TYPES) for (const id of ['ATS1-A', 'UPS-A', 'ROW1', 'USB-BUS-A', 'MBB-A']) ok(edit.setType(hall, id, t, 60));
    expect(
      edit
        .setType(hall, 'ATS1-A', 'sts', 60)
        .edges.filter((e) => e.to === 'ATS1-A')
        .map((e) => e.port),
    ).toEqual(['s1', 's2']);
  });
  it('puts items into a new lineup and out of it', () => {
    const r = edit.newLineup(plant, new Set(['P-101', 'P-102']));
    ok(r.doc);
    expect(node(r.doc, 'P-101').in).toBe(r.id);
    const back = ok(edit.setLineup(r.doc, new Set(['P-101', 'P-102']), null));
    expect(back.assemblies).toHaveLength(plant.assemblies.length);
  });
  it('reads numbers the way people write them', () => {
    const cases: [string, string, number | null][] = [
      ['480', 'V', 480],
      ['13.8 kV', 'V', 13800],
      ['13,800', 'V', 13800],
      ['13,8 kV', 'V', 13800],
      ['4,000 A', 'A', 4000],
      ['2.5 MVA', 'kVA', 2500],
      ['112.5', 'kVA', 112.5],
      ['1.5MW', 'kW', 1500],
      ['65 kA', 'kA', 65],
      ['5.75 %', '%', 5.75],
      ['65 kA', 'V', null],
      ['abc', 'V', null],
      ['0', 'A', null],
      ['', 'A', null],
    ];
    for (const [text, unit, want] of cases) expect(edit.readQuantity(text, unit), `${text} in ${unit}`).toBe(want);
  });
});

describe('checks', () => {
  it('lists doubtful readings from top to bottom and settles them', () => {
    const doc = {
      ...plant,
      nodes: plant.nodes.map((n) => (n.id === 'P-101' ? { ...n, source: { confidence: 0.3, text: 'P-1O1' } } : n.id === 'UTIL-1' ? { ...n, source: { confidence: 0.5 } } : n)),
    };
    const d = edit.doubts(doc);
    expect(d.map((x) => x.id)).toEqual(['UTIL-1', 'P-101']);
    expect(edit.doubts(ok(edit.settle(doc, d[0]!))).map((x) => x.id)).toEqual(['P-101']);
  });
  it('puts errors before warnings', () => {
    const bad = { ...plant, nodes: [...plant.nodes, { id: 'X', type: 'load' as const, pos: { x: 0, y: 0 } }] };
    expect(edit.issuesOf(bad).some((i) => i.ids.includes('X'))).toBe(true);
    expect(edit.issuesOf({ ...bad, nodes: [...bad.nodes, bad.nodes[0]!] })[0]!.severity).toBe('error');
  });
});

describe('sheet helpers', () => {
  it('reads winding connections', () => {
    expect(windingsOf({ windings: 'delta-wye' })).toEqual(['delta', 'wye']);
    expect(windingsOf({ vectorGroup: 'Dyn11' })).toEqual(['delta', 'wye-g']);
    expect(windingsOf({ windings: 'wye-delta' })).toEqual(['wye', 'delta']);
    expect(windingsOf({ windings: 'odd' })).toBeUndefined();
    expect(windingsOf(undefined)).toBeUndefined();
  });
  it('takes a corrected reading for a checked one, and a moved one not', () => {
    const doubt = { ...plant, nodes: plant.nodes.map((n) => ({ ...n, source: { confidence: 0.5 } })), edges: plant.edges.map((e) => ({ ...e, confidence: 0.5 })) };
    const of = (doc: OneLine, id: string) => doc.nodes.find((n) => n.id === id)!.source?.confidence;
    const one = new Set(['LF11']);
    expect(of(edit.moveNodes(doubt, one, 5, 5), 'LF11')).toBe(0.5);
    expect(of(edit.patchNodes(doubt, one, { side: 'A' }), 'LF11')).toBe(0.5);
    for (const doc of [edit.patchNodes(doubt, one, { tag: 'X' }), edit.patchNodes(doubt, one, { rating: { a: 5 } }), edit.setType(doubt, 'LF11', 'fuse', 10)]) {
      expect(of(doc, 'LF11')).toBe(1);
      expect(of(doc, 'LF12')).toBe(0.5);
    }
    const w = doubt.edges[3]!.id;
    expect(edit.patchEdge(doubt, w, { kind: 'cable' }).edges[3]!.confidence).toBe(1);
  });
  it('breaks notes at spaces and draws arrowheads only inside the wire', () => {
    expect(wrap('one two three four', 40, 9).join(' ')).toBe('one two three four');
    expect(
      chevrons(
        [
          [0, 0],
          [0, 100],
        ],
        26,
        10,
      ).match(/M/g),
    ).toHaveLength(4);
    expect(
      chevrons(
        [
          [0, 0],
          [0, 3],
        ],
        26,
        10,
      ),
    ).toBe('');
  });
});
