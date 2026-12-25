/** What the model works out from a document, and what it leaves alone. */
import { describe, expect, it } from 'vitest';
import { buildModel, Plant, DOUBT, issuesText, MAX_EDGES, MAX_MISTAKES, MAX_NODES, parseOneLine, uncheckedOf, type OneLine, type OneLineInput } from '../src/index';
import { doc, model } from './helpers';
import { SLOW } from '../../../tools/testing/pace';

type Nodes = OneLineInput['nodes'];
const codes = (m: ReturnType<typeof model>) => m.issues.filter((i) => i.severity !== 'info' || i.code === 'lineup-guessed' || i.code === 'stands-alone').map((i) => i.code);

it('keeps a connection selectable when an inferred lineup would have the same id', () => {
  const input = doc(
    [
      { id: 'U', type: 'utility' },
      { id: 'B', type: 'bus' },
    ],
    [],
  );
  const m = model({ ...input, edges: [{ id: 'B:gear', from: 'U', to: 'B' }] });
  expect(m.edges.has('B:gear')).toBe(true);
  expect(m.assemblies.has('B:gear')).toBe(false);
  expect(m.assemblies.get(m.nodes.get('B')!.assembly!)?.buses).toEqual(['B']);
});

it('reports missing utility and generator inputs without ruling out power when a battery supplies a load', () => {
  const m = model(
    doc(
      [
        { id: 'B', type: 'battery' },
        { id: 'L', type: 'load', rating: { kw: 1 } },
      ],
      [['B', 'L']],
    ),
  );
  expect(new Plant(m).solution.nodes.L!.status).toBe('energized');
  expect(m.issues.find((i) => i.code === 'no-source')).toMatchObject({ severity: 'warning', text: 'The one-line has no utility or generator.' });
});

describe('where a device is mounted', () => {
  const two = (tie: object = {}): Nodes => [
    { id: 'U', type: 'utility', rating: { v: 480 } },
    { id: 'M', type: 'breaker', in: 'S1' },
    { id: 'B1', type: 'bus', in: 'S1' },
    { id: 'B2', type: 'bus', in: 'S2' },
    { id: 'T', type: 'breaker', role: 'tie', normal: 'open', ...tie },
  ];
  const wires: [string, string][] = [
    ['U', 'M'],
    ['M', 'B1'],
    ['B1', 'T'],
    ['T', 'B2'],
  ];
  const lineups = {
    assemblies: [
      { id: 'S1', kind: 'lv-switchgear' as const },
      { id: 'S2', kind: 'lv-switchgear' as const },
    ],
  };

  it('is never guessed into a lineup of the document', () => {
    const m = model(doc(two(), wires, lineups));
    expect(m.nodes.get('T')!.assembly).toBeNull();
    expect(m.assemblies.get('S1')!.devices).toEqual(['M']);
    expect(m.issues.find((i) => i.code === 'stands-alone')).toMatchObject({ severity: 'info', ids: ['T'] });
  });
  it('is where the document says', () => {
    const m = model(doc(two({ in: 'S2' }), wires, lineups));
    expect(m.assemblies.get('S2')!.devices).toEqual(['T']);
    expect(codes(m)).toEqual([]);
  });
  it('is an assumption when no lineup holds the bus, and listed as one', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'M', type: 'breaker' },
          { id: 'B', type: 'bus', tag: 'MSB' },
          { id: 'F', type: 'breaker' },
          { id: 'L', type: 'load', rating: { kw: 5 } },
        ],
        [
          ['U', 'M'],
          ['M', 'B'],
          ['B', 'F'],
          ['F', 'L'],
        ],
      ),
    );
    expect(m.issues).toEqual([
      {
        severity: 'info',
        code: 'lineup-guessed',
        ids: ['B:gear'],
        text: 'Assumed: the one-line does not say in which lineup 2 devices are mounted. They are shown in one cabinet with the bus: 2 at MSB.',
      },
    ]);
  });
});

describe('what a lineup says holds for everything in it', () => {
  const m = model(
    doc(
      [
        { id: 'U', type: 'utility' },
        { id: 'M', type: 'breaker', in: 'S', rating: { a: 800, poles: 3 } },
        { id: 'B', type: 'bus', in: 'S' },
        { id: 'F', type: 'breaker', in: 'S', rating: { a: 100, poles: 3, ka: 100 } },
        { id: 'F1', type: 'breaker', in: 'S', rating: { a: 20, poles: 1 } },
        { id: 'F2', type: 'breaker', in: 'S', rating: { a: 20 } },
        { id: 'X', type: 'breaker', rating: { a: 20 } },
        { id: 'L1', type: 'load', rating: { v: 277, kw: 2 } },
        { id: 'L2', type: 'load', rating: { v: 277, kw: 2, phases: 1 } },
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'F'],
        ['B', 'F1'],
        ['B', 'F2'],
        ['B', 'X'],
        ['F1', 'L1'],
        ['F2', 'L2'],
      ],
      { assemblies: [{ id: 'S', kind: 'switchboard', rating: { v: 480, a: 800, ka: 65, phases: 3, wires: 4 } }] },
    ),
  );
  const r = (id: string) => m.nodes.get(id)!.rating;
  it('reaches buses and devices', () => {
    expect(r('B')).toMatchObject({ ka: 65, phases: 3, wires: 4 });
    // what is printed beside the bus and on its nameplate
    expect(m.nodes.get('B')!.node.rating).toMatchObject({ ka: 65, phases: 3, wires: 4 });
    expect(r('M')).toMatchObject({ a: 800, ka: 65, phases: 3, wires: 4 });
    expect(m.nodes.get('B')!.vLine).toBe(480);
    expect(m.nodes.get('U')!.vLine).toBe(480);
  });
  it('gives way to what an item says itself', () => {
    expect(r('F').ka).toBe(100);
    for (const id of ['F1', 'F2']) {
      expect(r(id)).toMatchObject({ ka: 65 });
      expect(r(id).phases).toBeUndefined();
      expect(m.nodes.get(id)!.phases).toBe(1);
    }
    expect(r('X')).toEqual({ a: 20 });
  });
  it('leaves the document as it was', () => {
    expect(m.doc.nodes.find((n) => n.id === 'B')!.rating).toBeUndefined();
    expect(m.nodes.get('M')!.node.rating).toEqual({ a: 800, poles: 3 });
  });
});

describe('a load between one line and the neutral', () => {
  const on = (system: object, load: object, above?: object) =>
    model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480, ...system } },
          { id: 'P', type: 'panel', tag: 'LP-1', rating: { a: 100 } },
          ...(above ? [{ id: 'CB', type: 'breaker' as const, rating: above }] : []),
          { id: 'L', type: 'load', rating: { kw: 3, ...load } },
        ],
        above
          ? [
              ['U', 'P'],
              ['P', 'CB'],
              ['CB', 'L'],
            ]
          : [
              ['U', 'P'],
              ['P', 'L'],
            ],
      ),
    );
  it.each([
    ['120 V on 208Y/120 V', { v: 208, phases: 3, wires: 4 }, { v: 120 }],
    ['277 V on 480Y/277 V', { v: 480, phases: 3, wires: 4 }, { v: 277 }],
    ['230 V on 400Y/230 V', { v: 400, phases: 3, wires: 4 }, { v: 230 }],
    ['120 V on 240/120 V, one phase', { v: 240, phases: 1, wires: 3 }, { v: 120 }],
    ['120 V where nobody says how many wires there are', { v: 208 }, { v: 120 }],
  ])('needs no remark: %s', (_n, system, load) => {
    const m = on(system, load);
    expect(m.issues).toEqual([]);
    const l = m.nodes.get('L')!;
    expect(l.phases).toBe(1);
    expect(l.vaLine).toBe(load.v);
  });
  it('is spread over three lines behind a three-pole breaker', () => {
    const m = on({ phases: 3, wires: 4 }, { v: 277 }, { a: 20, poles: 3 });
    expect(m.issues).toEqual([]);
    expect(m.nodes.get('L')).toMatchObject({ phases: 3, vLine: 277 });
    // 480Y/277 V: three times 277 V, and not 1.73 times 277 V
    expect(m.nodes.get('L')!.vaLine).toBeCloseTo(480 * Math.sqrt(3), 3);
    expect(on({ phases: 3, wires: 4 }, { v: 277 }, { a: 20 }).nodes.get('CB')!.phases).toBe(1);
  });
  it.each([
    ['120 V on 480 V', { v: 480, phases: 3, wires: 4 }, { v: 120 }, 'voltage-mismatch'],
    ['208 V on 480 V', { v: 480, phases: 3, wires: 4 }, { v: 208 }, 'voltage-mismatch'],
    ['a three-phase load of 120 V on 208 V', { v: 208, phases: 3, wires: 4 }, { v: 120, phases: 3 }, 'voltage-mismatch'],
    ['277 V on 480 V with three wires', { v: 480, phases: 3, wires: 3 }, { v: 277 }, 'no-neutral'],
    ['120 V on 240 V with two wires', { v: 240, phases: 1, wires: 2 }, { v: 120 }, 'no-neutral'],
  ])('gets a remark: %s', (_n, system, load, code) => {
    const m = on(system, load);
    expect(m.issues.map((i) => i.code)).toEqual([code]);
    expect(m.issues[0]!.text).toMatch(/LP-1/);
  });
});

describe('size', () => {
  const chain = (n: number, type: 'panel' | 'breaker', rating?: object, turned = false) => {
    const nodes: Nodes = [{ id: 'U', type: 'utility', side: 'A', rating: { v: 480, ...rating } }];
    for (let i = 0; i < n; i++) nodes.push({ id: `n${i}`, type });
    if (turned) nodes.reverse();
    return doc(
      nodes,
      Array.from({ length: n }, (_, i) => [i ? `n${i - 1}` : 'U', `n${i}`]),
    );
  };
  const whole = (d: OneLineInput) => ({ hz: 60, assemblies: [], interlocks: [], automation: [], procedures: [], ...d }) as OneLine;
  it.each([
    ['panels', 'panel', {}, false],
    ['breakers', 'breaker', {}, false],
    ['breakers on one phase, written from the end', 'breaker', { phases: 1 }, true],
  ] as const)('reads a chain of 9,000 %s in the time of its length', (_n, type, rating, turned) => {
    // past the limit of parseOneLine, so that a square in the time shows
    const d = whole(chain(9000, type, rating, turned));
    const t = performance.now();
    const m = buildModel(d);
    expect(performance.now() - t).toBeLessThan(1500 * SLOW);
    expect(m.nodes.get('n8999')).toMatchObject({ side: 'A', depth: 9000, vLine: 480 });
  });
  it('reads 4,500 loads on one bus as fast', () => {
    const nodes: Nodes = [{ id: 'B', type: 'bus' }];
    const wires: [string, string][] = [];
    for (let i = 0; i < 4500; i++) {
      nodes.push({ id: `c${i}`, type: 'breaker' }, { id: `l${i}`, type: 'load', side: i % 2 ? 'A' : 'B', rating: { kw: 1, phases: 1 } });
      wires.push(['B', `c${i}`], [`c${i}`, `l${i}`]);
    }
    const t = performance.now();
    buildModel(whole(doc(nodes, wires)));
    expect(performance.now() - t).toBeLessThan(1500 * SLOW);
  });
  it('refuses what would freeze the page, with a number', () => {
    const r = parseOneLine(chain(MAX_NODES, 'panel'));
    expect(r).toMatchObject({ ok: false, issues: [{ code: 'too-large', text: 'The one-line has 2,001 items. The most that opens is 2,000. Split it into several drawings.' }] });
    expect(parseOneLine(chain(MAX_NODES - 1, 'panel')).ok).toBe(true);
    const d = chain(1, 'panel');
    expect(parseOneLine({ ...d, edges: Array(MAX_EDGES + 1).fill(d.edges[0]) }).issues[0]!.text).toMatch(/4,001 connections/);
  });
});

describe('a feeder ring and a diamond', () => {
  it('finds the generator behind two paths, and ends on a ring', () => {
    const m = model(
      doc(
        [
          { id: 'G', type: 'generator', rating: { v: 480 } },
          { id: 'D1', type: 'switch' },
          { id: 'D2', type: 'switch' },
          { id: 'GB', type: 'breaker' },
          { id: 'B', type: 'bus' },
          { id: 'R1', type: 'breaker' },
          { id: 'R2', type: 'breaker' },
        ],
        [
          ['G', 'D1'],
          ['G', 'D2'],
          ['D1', 'GB'],
          ['D2', 'GB'],
          ['GB', 'B'],
          ['R1', 'R2'],
          ['R2', 'R1'],
        ],
      ),
    );
    expect(m.nodes.get('GB')!.role).toBe('generator');
    expect(m.nodes.get('R1')!.role).toBe('feeder');
  });
});

describe('what is wrong with a document', () => {
  const bad = (nodes: unknown[], edges: unknown[] = [], more: object = {}) => parseOneLine({ ...doc([], []), nodes, edges, ...more });
  it('names every mistake at once, in the shape and in the references, with the item and the field', () => {
    const r = bad(
      [
        { id: 'CB-1', type: 'Breaker', rating: { a: '400 A', volts: 480 } },
        { id: 'T', type: 'transformer', kva: 500, ratting: {}, in: 'NOPE' },
        { tag: 'MSB', type: 'bus' },
        { id: 'OK', type: 'bus' },
      ],
      [
        { id: 'C1', from: 'CB-1' },
        { id: 'C2', from: 'CB-1', to: 'ZZ' },
      ],
    );
    expect(r.ok).toBe(false);
    const texts = r.issues.map((i) => i.text);
    expect(texts).toContainEqual(expect.stringMatching(/^Item CB-1: "type" is the text "Breaker"\. It must be "utility", .* Did you mean "breaker"\?$/));
    for (const t of [
      'Item CB-1: "rating.a" is the text "400 A". It must be a number, without quotes and without a unit.',
      'Item CB-1: "rating.volts" is not a field of this format. Did you mean "rating.v"?',
      'Item T: "kva" is not a field of this format. Did you mean "rating.kva"?',
      'Item T: "ratting" is not a field of this format. Did you mean "rating"?',
      'Item number 3 in "nodes" ("MSB"): "id" is missing. It must be a text in quotes.',
      'Connection C1: "to" is missing. It must be a text in quotes.',
      'T is built into NOPE, which is not in the document.',
      'Connection C2 ends at ZZ, which is not in the document.',
    ])
      expect(texts).toContain(t);
    expect(r.issues.find((i) => i.text.includes('ratting'))!.ids).toEqual(['T']);
    expect(texts).toHaveLength(9);
  });
  it('stops at twenty and says how many more there are', () => {
    const r = bad(Array.from({ length: 33 }, (_, i) => ({ id: `n${i}` })));
    expect(r.issues).toHaveLength(MAX_MISTAKES + 1);
    expect(r.issues.at(-1)!.text).toBe('And 13 more.');
    expect(issuesText(r.issues, 1)).toMatch(/^Item n0: "type" is missing\. .* And 32 more\.$/);
    expect(issuesText(r.issues.slice(0, 2))).not.toMatch(/more/);
  });
  it('never speaks the language of the parser', () => {
    const values = [undefined, null, '', 'x', 0, -1, 1.5, 1e999, NaN, true, [], ['x'], {}, { x: 1 }, 'y'.repeat(3000)];
    const good = {
      schema: 'open-line-3d/1',
      id: 't',
      name: 't',
      hz: 60,
      description: 'd',
      drawing: { number: '1', notes: ['a'] },
      origin: { kind: 'manual', reviewed: true },
      nodes: [
        {
          id: 'a',
          type: 'bus',
          tag: 'a',
          normal: 'open',
          pos: { x: 1, y: 1 },
          bar: { half: 1, dir: 'h' },
          rating: { v: 1, phases: 3, wires: 4, poles: 3, pf: 1 },
          params: { p: 1 },
          source: { page: 1, box: [1, 1, 1, 1], confidence: 1 },
        },
        { id: 'b', type: 'breaker' },
        { id: 'c', type: 'breaker' },
        { id: 'd', type: 'breaker' },
      ],
      edges: [{ id: 'e', from: 'a', to: 'b', port: 'input', kind: 'cable', lengthM: 1, confidence: 1 }],
      assemblies: [{ id: 'g', kind: 'mcc', arcFlash: { boundaryM: 1, study: 's' } }],
      interlocks: [{ id: 'k', kind: 'max-closed', max: 1, ids: ['b', 'c'] }],
      automation: [{ id: 'm', kind: 'main-tie-main', mains: ['b', 'c'], tie: 'd', delayS: 1 }],
      procedures: [{ id: 'p', title: 't', steps: [{ id: '1', target: 'a', title: 's', expect: { id: 'a', state: 'dead' } }] }],
    };
    expect(parseOneLine(good).ok).toBe(true);
    const paths: (string | number)[][] = [];
    const walk = (x: unknown, path: (string | number)[]) => {
      if (path.length) paths.push(path);
      if (typeof x === 'object' && x !== null) for (const [k, v] of Object.entries(x)) walk(v, [...path, Array.isArray(x) ? Number(k) : k]);
    };
    walk(good, []);
    expect(paths.length).toBeGreaterThan(80);
    let refused = 0;
    for (const path of paths)
      for (const v of values) {
        const d = structuredClone(good) as unknown;
        const last = path.at(-1)!;
        (path.slice(0, -1).reduce<unknown>((x, k) => (x as Record<string, unknown>)[k], d) as Record<string, unknown>)[last] = v;
        const r = parseOneLine(d);
        if (r.ok) continue;
        refused++;
        for (const i of r.issues) {
          expect(i.text, path.join('.')).not.toMatch(/expected|received|Invalid|undefined|Unrecognized|something else|another way|\[object|\bInfinity\b/);
          expect(i.text, path.join('.')).toMatch(/^[A-Zabcdegkmp].*[.?]$/);
          expect(i.text.length, path.join('.')).toBeLessThan(420);
        }
      }
    expect(refused).toBeGreaterThan(500);
  });
});

describe('readings that nobody checked', () => {
  it('are counted in one place, for items and connections', () => {
    const d = doc(
      [
        { id: 'a', type: 'bus', source: { confidence: 0.4, text: 'MSB?' } },
        { id: 'b', type: 'bus', source: { confidence: DOUBT } },
        { id: 'c', type: 'bus' },
      ],
      [],
    );
    const m = model({ ...d, edges: [{ id: 'e', from: 'a', to: 'b', confidence: 0.79 }] });
    expect(m.unchecked).toEqual([
      { kind: 'node', id: 'a', confidence: 0.4, text: 'MSB?' },
      { kind: 'edge', id: 'e', confidence: 0.79, text: null },
    ]);
    expect(uncheckedOf(m.doc)).toEqual(m.unchecked);
  });
});
