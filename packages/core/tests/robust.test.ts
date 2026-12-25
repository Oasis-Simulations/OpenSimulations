import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, Plant } from '../src/index';
import { doc, model, sample, SAMPLES } from './helpers';
import { dice } from './dice';
import { breathe } from '../../../tools/testing/pace';

/** where a value holds a number that JSON would write as null */
const notFinite = (x: unknown, path = ''): string[] =>
  typeof x === 'number' ? (Number.isFinite(x) ? [] : [path]) : x && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => notFinite(v, `${path}.${k}`)) : [];

describe('documents that look right and are not', () => {
  it('names an input that the item does not have', () => {
    for (const [type, port, has] of [
      ['ats', 'input', /normal and emergency/],
      ['sts', 'normal', /s1 and s2/],
      ['ups', 's1', /input, bypass and dc/],
    ] as const) {
      const r = parseOneLine(
        doc(
          [
            { id: 'U', type: 'utility' },
            { id: 'X', type },
          ],
          [['U', 'X', port]],
        ),
      );
      expect(r.ok, type).toBe(false);
      expect(r.issues).toMatchObject([{ code: 'wrong-port', text: expect.stringMatching(has) }]);
    }
  });
  it('refuses ids that JavaScript keeps for itself, for items, lineups and connections', () => {
    for (const id of ['__proto__', 'constructor', 'prototype', 'hasOwnProperty', 'toString']) {
      const n = parseOneLine(doc([{ id, type: 'bus' }], []));
      expect(n.ok, id).toBe(false);
      expect(n.issues[0]!.text).toMatch(/reserved name/);
      const m = parseOneLine(doc([{ id: 'a', type: 'bus', in: id }], [], { assemblies: [{ id, kind: 'switchboard' }] }));
      expect(m.ok, `lineup ${id}`).toBe(false);
    }
  });
  it('refuses an interlock or a transfer scheme on something without contacts', () => {
    const nodes = [
      { id: 'a', type: 'breaker' as const },
      { id: 'b', type: 'breaker' as const },
      { id: 'c', type: 'bus' as const },
    ];
    const codes = (rest: object) => parseOneLine(doc(nodes, [], rest)).issues.map((i) => i.code);
    expect(codes({ interlocks: [{ id: 'k', kind: 'max-closed', max: 1, ids: ['a', 'c'] }] })).toEqual(['not-a-switch']);
    expect(codes({ automation: [{ id: 'm', kind: 'main-tie-main', mains: ['a', 'b'], tie: 'c' }] })).toEqual(['not-a-switch']);
    expect(codes({ automation: [{ id: 'm', kind: 'main-tie-main', mains: ['a', 'a'], tie: 'b' }] })).toEqual(['named-twice']);
  });
  it('follows a ring of breakers on the battery side once', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'X', type: 'ups' },
          { id: 'A', type: 'breaker' },
          { id: 'B', type: 'breaker' },
          { id: 'L', type: 'load', rating: { kw: 10 } },
        ],
        [
          ['U', 'X'],
          ['A', 'B'],
          ['B', 'A'],
          ['B', 'X', 'dc'],
          ['X', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.step(1);
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
});

describe('2,000 documents with faults in them', () => {
  /** change, remove, copy or swap something anywhere in the document */
  const spoil = (d: any, roll: () => number) => {
    const pick = <T>(xs: T[]): T => xs[Math.floor(roll() * xs.length)]!;
    const types = ['utility', 'generator', 'transformer', 'breaker', 'switch', 'fuse', 'bus', 'ats', 'sts', 'ups', 'battery', 'pdu', 'panel', 'load'];
    const junk = [null, 0, -1, 1e9, '', 'x', [], {}, true, NaN, '__proto__'];
    const node = pick<any>(d.nodes);
    const edge = pick<any>(d.edges);
    pick([
      () => (node.type = pick(types)),
      () => (node.type = pick(types)),
      () => (edge.port = pick(['input', 'bypass', 'dc', 'normal', 'emergency', 's1', 's2', 'feedA', 'feedB'])),
      () => delete edge.port,
      () => ([edge.from, edge.to] = [edge.to, edge.from]),
      () => (edge.to = pick<any>(d.nodes).id),
      () => (edge.from = pick<any>(d.nodes).id),
      () => d.edges.push({ id: `n${d.edges.length}`, from: pick<any>(d.nodes).id, to: pick<any>(d.nodes).id }),
      () => d.edges.splice(d.edges.indexOf(edge), 1),
      () => d.nodes.splice(d.nodes.indexOf(node), 1),
      () => delete node.rating,
      () => (node.rating = { ...node.rating, [pick(['v', 'kw', 'kva', 'a', 'pf', 'vSecondary', 'phases'])]: pick([0, 1, 3, 0.01, 480, 1e6, -5]) }),
      () => (node.normal = pick(['open', 'closed', 'tripped', 'racked-out'])),
      () => (node.role = pick(['main', 'tie', 'feeder', 'generator', 'bypass'])),
      () => (node.params = { runtimeMin: pick([0, -1, 'x', 1e9]) }),
      () => delete node.in,
      () => (node[pick(Object.keys(node))] = pick(junk)),
      () => (edge[pick(Object.keys(edge))] = pick(junk)),
      () => (d[pick(Object.keys(d))] = pick(junk)),
      () => Array.isArray(d.automation) && d.automation.length && (pick<any>(d.automation)[pick(['tie', 'delayS', 'mains'])] = pick([...junk, ['a', 'b'], node.id])),
      () => Array.isArray(d.interlocks) && d.interlocks.length && (pick<any>(d.interlocks)[pick(['max', 'ids'])] = pick([...junk, [node.id]])),
    ])();
  };
  it('has a check that finds a charge that is not a number', () => {
    const snapshot = new Plant(sample('server-room')).snapshot();
    expect(notFinite(snapshot)).toEqual([]);
    snapshot.ups['UPS-1']!.soc = NaN;
    expect(notFinite(snapshot)).toEqual(['.ups.UPS-1.soc']);
  });
  it('are refused with a reason, or run for a minute with sound numbers', async () => {
    const roll = dice(2026);
    const originals = SAMPLES.map((s) => JSON.stringify(sample(s).doc));
    let ran = 0;
    for (let i = 0; i < 2000; i++) {
      await breathe();
      const d = JSON.parse(originals[i % originals.length]!);
      for (let k = 1 + Math.floor(roll() * 4); k > 0; k--) if (Array.isArray(d.nodes) && d.nodes.length && Array.isArray(d.edges) && d.edges.length) spoil(d, roll);
      const text = JSON.stringify(d);
      try {
        const r = parseOneLine(d);
        if (!r.ok) {
          expect(r.issues.length).toBeGreaterThan(0);
          continue;
        }
        const p = new Plant(buildModel(r.doc));
        const ids = Object.keys(p.state.utilities);
        if (ids.length) p.apply({ cmd: 'utility.set', id: ids[Math.floor(roll() * ids.length)]!, on: false });
        for (const id of Object.keys(p.state.switches)) if (roll() < 0.05) p.apply({ cmd: 'switch.set', id, to: roll() < 0.5 ? 'open' : 'closed' });
        p.step(60);
        for (const n of Object.values(p.solution.nodes))
          if (![n.kw, n.amps, n.kva, n.pct ?? 0].every((x) => Number.isFinite(x) && x >= 0)) throw new Error(`${n.id}: ${n.kw} kW, ${n.amps} A, ${n.pct} %`);
        const odd = notFinite(p.snapshot());
        if (odd.length) throw new Error(`not a number in the snapshot: ${odd.join(', ')}`);
        ran++;
      } catch (e) {
        throw new Error(`document ${i}: ${(e as Error).stack}\n${text.slice(0, 200)}`);
      }
    }
    // a good part must get through the check, or this proves nothing
    expect(ran).toBeGreaterThan(600);
  });
});
