import { describe, expect, it } from 'vitest';
import { buildModel, type Model, type OneLine } from '@openline3d/core';
import { cableNotes, doubtSpots, drawnLayout, farLabels, farTags, glyphOf, glyphsOf, groupTitle, layoutSheet, paperOf, systemText } from '../src/sheet';
import {
  annotated,
  bigFaults,
  crossings,
  document,
  DOCUMENTS,
  Draft,
  drawn,
  farFaults,
  faults,
  fourteenFeeders,
  large,
  mainTieMain,
  modelOf,
  noteFaults,
  onePanel,
  paperFaults,
  plant,
  radial,
  sample,
  SAMPLES,
  scattered,
  shuffled,
  sideRule,
  sixSets,
  tangle,
  twoN,
} from './sheet-rules';
import { busy, SLOW } from '../../../tools/testing/pace';

const check = (doc: unknown) => {
  const m = modelOf(doc);
  const s = layoutSheet(m);
  expect(faults(m, s).slice(0, 12)).toEqual([]);
  return s;
};

describe('automatic drawing', () => {
  for (const n of [1, 2, 3, 7, 20, 60]) it(`draws a radial board with ${n} loads`, () => (check(radial(n)), void check(radial(n, true))));
  for (const n of [1, 2, 3, 4, 5, 6]) it(`draws a 2N plant with ${n} UPS on each side`, () => void check(twoN(n)));

  it('puts ties between bus halves, on their level', () => {
    for (const n of [2, 3, 4]) {
      const s = check(mainTieMain(n));
      for (let i = 1; i < n; i++) {
        expect(s.nodes[`T${i}a`]!.y).toBe(s.nodes[`B${i}`]!.y);
        const xs = [s.nodes[`B${i}`]!.x, s.nodes[`T${i}a`]!.x, s.nodes[`B${i + 1}`]!.x];
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
      }
    }
  });
  it('draws ring buses and ties between two lineups', () => {
    check(mainTieMain(3, { ring: true }));
    check(mainTieMain(2, { twoBreakers: true }));
    check(mainTieMain(2, { twoBreakers: true, lineups: true }));
    check(mainTieMain(4, { ring: true, twoBreakers: true, lineups: true }));
  });

  it('draws one node, loose nodes and nodes without a source', () => {
    const one = new Draft();
    one.n('X', 'load');
    check(one.doc());
    const loose = new Draft();
    for (let i = 0; i < 30; i++) loose.n(`X${i}`, (['bus', 'breaker', 'panel', 'ups', 'load'] as const)[i % 5]!);
    loose.run('X0', 'X1', 'X2');
    check(loose.doc());
  });

  it('tries graphs of many shapes', () => {
    const fans = (doc: ReturnType<typeof plant>, bus: RegExp) => doc.nodes.filter((n) => bus.test(n.id)).map((n) => doc.edges.filter((e) => e.from === n.id).length);
    const plants = Array.from({ length: 80 }, (_, i) => plant(i + 1));
    expect(new Set(plants.flatMap((p) => fans(p, /^MAIN BUS/))).size).toBeGreaterThan(5);
    expect(new Set(plants.flatMap((p) => fans(p, /^LP-/)))).toEqual(new Set([1, 2, 3, 4]));
    const tangles = Array.from({ length: 60 }, (_, i) => tangle(i + 1, 4 + ((i + 1) % 23)));
    expect(tangles.filter((t) => !t.edges.length)).toEqual([]);
    for (const home of ['X', 'Y']) expect(tangles.filter((t) => t.nodes.some((n) => n.in === home)).length).toBeGreaterThan(20);
  });
  it('draws any graph', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = modelOf(tangle(seed, 4 + (seed % 23)));
      expect([seed, ...faults(m, layoutSheet(m)).slice(0, 6)]).toEqual([seed]);
    }
  });

  it('keeps power flowing down in a radial plant', () => {
    const m = modelOf(sample('commercial-service'));
    const s = layoutSheet(m);
    for (const e of m.edges.values()) expect(s.nodes[e.to]!.y).toBeGreaterThan(s.nodes[e.from]!.y);
  });

  it('gives feeders of one bus even spacing', () => {
    const s = layoutSheet(modelOf(sample('data-hall-2n')));
    const x = ['MD1-A', 'MD2-A', 'MD3-A', 'MD4-A'].map((i) => s.nodes[i]!.x);
    expect(new Set(x.slice(1).map((v, i) => v - x[i]!)).size).toBe(1);
  });

  it('does not depend on the order in the file', () => {
    for (const doc of [...SAMPLES.map(sample), twoN(3), radial(12), mainTieMain(3)]) {
      const want = JSON.stringify(layoutSheet(modelOf(doc)));
      for (const seed of [1, 2, 3]) expect(JSON.stringify(layoutSheet(modelOf(shuffled(doc, seed)))) === want, `${doc.id}, order ${seed}`).toBe(true);
    }
  });

  it('is quick', () => {
    const time = (doc: unknown) => {
      const m = modelOf(doc);
      const rounds = Array.from({ length: 12 }, () => {
        const t = busy();
        layoutSheet(m);
        return busy() - t;
      });
      // the first rounds also compile the code
      return Math.min(...rounds);
    };
    expect(time(sample('data-hall-2n'))).toBeLessThan(200 * SLOW);
    expect(time(large(400))).toBeLessThan(1000 * SLOW);
  });
});

describe('what a plan checker looks for', () => {
  const plants: [string, unknown][] = [
    ...SAMPLES.map((id): [string, unknown] => [id, sample(id)]),
    ['six sets', sixSets()],
    ['fourteen feeders', fourteenFeeders()],
    ['one panel', onePanel()],
    ...DOCUMENTS.map((id): [string, unknown] => [id, document(id)]),
  ];
  it.each(plants)('leaves air around the letters of %s', (_, doc) => {
    const m = modelOf(doc);
    expect(faults(m, layoutSheet(m), { air: 1.5 })).toEqual([]);
  });
  it('does so in any plant', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const m = modelOf(plant(seed));
      const s = layoutSheet(m);
      expect([
        seed,
        ...faults(m, s, { air: 1.5 }).slice(0, 6),
        ...farFaults(m, s).slice(0, 4),
        ...bigFaults(m, s).slice(0, 4),
        ...paperFaults(m, s, { live: seed % 2 > 0 }).slice(0, 4),
      ]).toEqual([seed]);
    }
  });
  it('keeps the open blade out of the label', () => {
    // the arc of an open breaker reaches 11.5 units to the right of its axis
    for (const [, doc] of plants) {
      const m = modelOf(doc);
      const s = layoutSheet(m);
      for (const n of Object.values(s.nodes)) {
        const open = m.nodes.get(n.id)!.node.normal === 'open';
        if (open && n.label.anchor === 'start') expect(n.label.x - n.x, n.id).toBeGreaterThanOrEqual(14);
        if (open && n.label.anchor === 'middle') {
          // above the arc, or below the wire
          const [above, below] = [n.y - (n.label.y + 12 * (n.label.lines.length - 1)), n.label.y - 9 - n.y];
          expect(above >= 15 || below >= 10, `${n.id} ${above} ${below}`).toBe(true);
        }
      }
    }
  });

  it('draws side B by the rule of side A, whole', () => {
    const swap = (id: string) => (/-A\b/.test(id) ? id.replace(/-A\b/, '-B') : null);
    const hall = modelOf(sample('data-hall-2n'));
    const s = layoutSheet(hall);
    const twin = (id: string) => (swap(id) && hall.nodes.has(swap(id)!) ? swap(id) : null);
    expect(sideRule(s, twin)).toBe('twin');
    expect(crossings(s)).toBeLessThanOrEqual(12);
    for (const n of [2, 3, 4]) expect(sideRule(layoutSheet(modelOf(twoN(n))), swap), `${n} UPS`).not.toBeNull();
  });
  it('keeps the commercial service in order', () => {
    const s = layoutSheet(modelOf(sample('commercial-service')));
    // the only one: the generator reaches the first transfer switch across the feeder of the second
    expect(crossings(s)).toBe(1);
  });

  it.each(plants)('makes the far tags of %s large without touching anything', (_, doc) => {
    const m = modelOf(doc);
    expect(farFaults(m, layoutSheet(m))).toEqual([]);
  });
  it.each(plants)('prints the ratings of %s as soon as there is room for them', (_, doc) => {
    const m = modelOf(doc);
    const s = layoutSheet(m);
    expect(bigFaults(m, s)).toEqual([]);
    const { levels } = farLabels(s, farTags(m, s));
    const rated = Object.values(s.nodes).filter((n) => n.label.lines.length > 1).length;
    // a drawing of 1100 units in height fills a pane of 595 px at 0.52
    const at = levels.filter((l) => l.from <= 0.52).pop();
    expect(at?.ids.size ?? 0).toBeGreaterThanOrEqual(0.8 * rated);
  });

  it('gives equal boards one height, and puts them in the order of their tags', () => {
    const at = (doc: unknown) => layoutSheet(modelOf(doc)).nodes;
    const level = (n: ReturnType<typeof at>, ...ids: string[]) => {
      expect(new Set(ids.map((i) => n[i]!.y)).size, ids.join()).toBe(1);
      expect(ids.map((i) => n[i]!.x)).toEqual(ids.map((i) => n[i]!.x).sort((a, b) => a - b));
    };
    const block = at(document('block-redundant'));
    level(block, 'UTIL-1', 'UTIL-2');
    level(block, 'TX-1', 'TX-2');
    level(block, 'SB-1', 'SB-2');
    level(block, 'STS-1', 'STS-2', 'STS-3');
    const hall = at(sample('data-hall-2n'));
    level(hall, 'MSB-BUS-A', 'GSB-BUS-A', 'MSB-BUS-B', 'GSB-BUS-B');
    level(hall, 'ATS1-A', 'ATS2-A', 'ATS1-B', 'ATS2-B');
    level(hall, 'ROW1', 'ROW2', 'ROW3', 'ROW4');
    level(at(document('two-substations')), 'BUS-1', 'BUS-2');
    level(at(document('fifty-hertz')), 'Q1', 'Q2', 'Q3', 'Q4');
    // two feeders of seven stand apart from their neighbours, because the other order crosses wires
    const f = at(sample('commercial-service'));
    const row = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'].sort((a, b) => f[a]!.x - f[b]!.x);
    expect(row.filter((id, i) => i > 0 && id < row[i - 1]!).length).toBeLessThanOrEqual(1);
  });
  it('puts the first source of every transfer switch on the left', () => {
    for (const [name, doc] of plants) {
      const m = modelOf(doc);
      const s = layoutSheet(m);
      for (const n of Object.values(s.nodes)) {
        if ((n.symbol !== 'ats' && n.symbol !== 'sts') || n.dir !== 'down') continue;
        const x = (port: RegExp) => m.links.filter((l) => l.edge.to === n.id && port.test(l.b)).map((l) => n.taps[l.edge.id]![0])[0];
        const [a, b] = [x(/#(normal|s1)$/), x(/#(emergency|s2)$/)];
        if (a !== undefined && b !== undefined) expect(a, `${name} ${n.id}`).toBeLessThan(b);
      }
    }
  });

  it.each([...SAMPLES, ...DOCUMENTS])('prints every cable of %s beside its wire, on paper and on the screen', (id) => {
    const m = modelOf(annotated(DOCUMENTS.includes(id as never) ? document(id) : sample(id)));
    const s = layoutSheet(m);
    expect(faults(m, s, { air: 1.5 })).toEqual([]);
    expect(noteFaults(m, s)).toEqual([]);
    for (const place of ['side', 'foot'] as const) expect(paperFaults(m, s, { live: false, place })).toEqual([]);
    const said = paperOf(m, s, { live: false }).ink.flatMap((i) => (i.t === 'text' ? [i.s] : []));
    const all = said.join(' ').replace(/\s+/g, '');
    for (const e of m.edges.values()) if (e.conductors) expect(all).toContain(e.conductors.replace(/\s+/g, ''));
    // nearly all of them stand on the drawing; the rest is listed beside it
    const { notes, listed } = cableNotes(m, s);
    expect(listed.length).toBeLessThanOrEqual(0.15 * (notes.length + listed.length));
    if (listed.length) expect(said).toContain('CABLES');
  });
  it('prints cables on a drawing with its own positions, or lists them', () => {
    for (const id of SAMPLES) {
      const m = modelOf(annotated(drawn(sample(id), 1)));
      const s = layoutSheet(m);
      expect(s.source).toBe('drawing');
      expect(noteFaults(m, s).filter((f) => f.startsWith('the cable'))).toEqual([]);
      expect(paperFaults(m, s, { live: false })).toEqual([]);
    }
  });
  it('gives the length in the units of the country, and says nothing that the document does not say', () => {
    const text = (doc: unknown) => {
      const m = modelOf(doc);
      return cableNotes(m, layoutSheet(m)).notes.map((n) => n.lines.join(' '));
    };
    expect(text(document('two-substations'))).toEqual(['3-1/C 4/0 35 kV 394 ft (120 m)', '3-1/C 4/0 35 kV 394 ft (120 m)']);
    const metric = document('fifty-hertz');
    expect(text({ ...metric, edges: metric.edges.map((e, i) => (i ? e : { ...e, lengthM: 38.5 })) })).toEqual(['38.5 m']);
    expect(text(metric)).toEqual([]);
  });

  it('says on paper how many readings nobody has checked, and marks each of them', () => {
    const words = (m: Model) => paperOf(m, layoutSheet(m), { live: false }).ink.flatMap((i) => (i.t === 'text' ? [i.s] : []));
    const m = modelOf(annotated(sample('commercial-service')));
    const count = m.unchecked.length;
    expect(count).toBeGreaterThan(10);
    const said = words(m);
    expect(said).toContain(`${count} READINGS NOT CHECKED`);
    expect(said.filter((w) => w === '?')).toHaveLength(count);
    const server = sample('server-room');
    expect(words(modelOf({ ...server, nodes: server.nodes.map((n, i) => (i ? n : { ...n, source: { confidence: 0.3 } })) }))).toContain('1 READING NOT CHECKED');
    expect(words(modelOf(sample('commercial-service'))).join(' ')).not.toMatch(/NOT CHECKED|\?/);
  });
  it('marks a doubtful connection between two symbols that touch', () => {
    const d = new Draft();
    d.n('A', 'switch', { pos: { x: 50, y: 50 } });
    d.n('B', 'switch', { pos: { x: 50, y: 90 } });
    d.run('A', 'B');
    d.edges[0]!.confidence = 0.2;
    const m = modelOf(d.doc());
    const s = drawnLayout(m, { exact: true, scale: 1 });
    expect(s.wires[0]!.pts).toEqual([[50, 70]]);
    const [spot, ...more] = doubtSpots(m, s);
    expect(more).toEqual([]);
    expect([spot!.id, spot!.y]).toEqual(['e0', 70]);
    // beside the two, on neither of them
    expect(Math.abs(spot!.x - 50)).toBeGreaterThan(10);
    expect(paperOf(m, s, { live: false }).ink.filter((i) => i.t === 'text' && i.s === '?')).toHaveLength(1);
  });
  it('reads the cables and the doubts of the model it is given, also over a layout that served another one', () => {
    const d = new Draft();
    d.n('A', 'switch');
    d.n('B', 'switch');
    d.run('A', 'B');
    const before = modelOf(d.doc());
    const s = layoutSheet(before);
    expect([cableNotes(before, s), doubtSpots(before, s)]).toEqual([{ notes: [], listed: [] }, []]);
    Object.assign(d.edges[0]!, { conductors: '3#12', confidence: 0.1 });
    const after = modelOf(d.doc());
    const { notes, listed } = cableNotes(after, s);
    expect([...notes.map((n) => n.edge), ...listed]).toEqual(['e0']);
    expect(doubtSpots(after, s).map((q) => q.id)).toEqual(['e0']);
    expect(cableNotes(before, s).notes).toEqual([]);
  });
  it('keeps the strip below a small wide drawing low, also with a note', () => {
    const d = new Draft();
    d.n('Q'.repeat(32), 'switch', { rating: { a: 30 } });
    const m = modelOf({ ...d.doc(), drawing: { notes: ['A note.'] } });
    const s = layoutSheet(m);
    const p = paperOf(m, s, { live: true });
    expect(p.place).toBe('foot');
    expect(p.strip[3]).toBeLessThan(400);
    expect(paperFaults(m, s, { live: true })).toEqual([]);
  });

  it('prints what a lineup says for everything in it once', () => {
    const lineup = (rating: object, buses: number, own: object = {}) => {
      const d = new Draft();
      d.assemblies.push({ id: 'SG', kind: 'lv-switchgear', rating });
      for (let i = 1; i <= buses; i++) {
        d.n(`U${i}`, 'utility', { rating: { v: 480 } });
        d.n(`M${i}`, 'breaker', { in: 'SG', rating: { a: 2000, poles: 3 } });
        d.n(`B${i}`, 'bus', { in: 'SG', rating: { v: 480, a: 2000, ...own } });
        d.n(`P${i}`, 'panel', { in: 'SG', rating: { a: 100 } });
        d.run(`U${i}`, `M${i}`, `B${i}`, `P${i}`);
      }
      const m = modelOf(d.doc());
      const s = layoutSheet(m);
      expect(faults(m, s, { air: 1.5 })).toEqual([]);
      return [groupTitle(m, 'SG'), ...Object.values(s.nodes).flatMap((n) => n.label.lines)].join(' | ');
    };
    const count = (text: string, w: string) => text.split(w).length - 1;
    const all = { ka: 65, phases: 3, wires: 4 };
    // one bus prints it itself, several have it from the enclosure
    for (const buses of [1, 2, 3]) {
      const text = lineup(all, buses);
      expect([buses, count(text, '65 kA'), count(text, '3PH'), count(text, '4W')]).toEqual([buses, 1, 1, 1]);
    }
    expect(lineup(all, 1)).toContain('480Y/277 V, 3PH, 4W | 2000 A, 65 kA');
    expect(lineup(all, 2)).toContain('SG  LV SWITCHGEAR  65 kA, 3PH, 4W');
    // a device that has a rating of its own prints it; one that only shares that of the lineup does not
    const own = new Draft();
    own.n('CB', 'breaker', { rating: { a: 400, poles: 3, ka: 35 } });
    expect(layoutSheet(modelOf(own.doc())).nodes.CB!.label.lines).toEqual(['CB', '400 A', '3P, 35 kA']);
    // buses that say it themselves need no second word on the enclosure
    expect(count(lineup(all, 2, all), '65 kA')).toBe(2);
    expect(count(lineup({}, 2), 'kA')).toBe(0);
    const text = layoutSheet(modelOf(document('two-substations'))).nodes['MV-BUS']!.label.lines.join(' | ');
    expect(text).toBe('MV-BUS | 34.5 kV, 3PH, 3W | 1200 A, 25 kA');
  });

  const NOTES = [
    'Short.',
    'All breakers are drawn in the normal position of the plant with both utility lines in service and no generator running.',
    'A-word-that-is-much-longer-than-the-strip-is-wide-and-has-no-space-in-it-at-all',
  ];
  it.each([0, 1, 6, 25])('prints %i notes and the title block inside their lines', (count) => {
    const notes = Array.from({ length: count }, (_, i) => NOTES[i % 3]!);
    for (const [name, doc] of [...plants, ['60 loads', radial(60)] as const])
      for (const title of ['P', 'A very long name of a project that nobody would want to write by hand on a drawing of this size'])
        for (const place of ['side', 'foot'] as const)
          for (const live of [true, false]) {
            const d = modelOf(doc).doc;
            const m = buildModel({
              ...d,
              name: title,
              drawing: { ...d.drawing, number: 'E-601-A-LONG-NUMBER', by: 'A long name of an office, checked by another long name', notes },
            } as OneLine);
            const s = layoutSheet(m);
            expect([name, ...paperFaults(m, s, { live, place }).slice(0, 5)]).toEqual([name]);
            const said = paperOf(m, s, { live, place }).ink.flatMap((i) => (i.t === 'text' && i.note ? [i.s] : []));
            expect(said.join('').replace(/\s/g, '')).toBe(
              notes
                .map((n, i) => `${i + 1}.${n}`)
                .join('')
                .replace(/\s/g, ''),
            );
          }
  });
  it.each(plants)('explains in the legend of %s all symbols it uses, and only those', (_, doc) => {
    const m = modelOf(doc);
    const used = new Set([...m.nodes.keys()].map((id) => glyphOf(m, id)));
    const shown = new Set(paperOf(m, layoutSheet(m), { live: true }).ink.flatMap((i) => (i.t === 'glyph' ? [i.glyph] : [])));
    expect(shown).toEqual(used);
  });

  it('labels what is normally open, both voltages and the system', () => {
    const lines = (id: string, tag: string) => layoutSheet(modelOf(sample(id))).nodes[tag]!.label.lines.join(' | ');
    expect(lines('industrial-mv', '52-T')).toContain('N.O.');
    expect(lines('data-hall-2n', 'MBB-A')).toContain('N.O.');
    expect(lines('data-hall-2n', '52-M-A')).not.toContain('N.O.');
    expect(lines('data-hall-2n', 'PDU1-A')).toContain('480 V - 415 V');
    expect(lines('data-hall-2n', 'MSB-BUS-A')).toContain('480Y/277 V, 3PH, 4W');
    expect(lines('commercial-service', 'T-1')).toContain('12.47 kV - 480Y/277 V');
    expect(systemText(480, undefined)).toBe('480 V');
    expect(systemText(480, { phases: 3, wires: 3 })).toBe('480 V, 3PH, 3W');
    expect(systemText(13800, { phases: 3, wires: 3 })).toBe('13.8 kV, 3PH, 3W');
    expect(systemText(208, { phases: 3, wires: 4 })).toBe('208Y/120 V, 3PH, 4W');
  });
  it('gives a starter and a medium-voltage breaker symbols of their own', () => {
    const g = glyphsOf(modelOf(sample('industrial-mv'))).map((x) => x.glyph);
    expect(g).toEqual(expect.arrayContaining(['starter', 'mv-breaker', 'drawout-breaker']));
    expect(g).not.toContain('breaker');
  });
});

describe('a drawing with its own positions', () => {
  it('keeps the arrangement at any scale', () => {
    for (const id of SAMPLES)
      for (const unit of [0.01, 0.4, 25]) {
        const d = drawn(sample(id), unit);
        const s = check(d);
        expect(s.source).toBe('drawing');
        // who is left of whom, and who is above whom, stays as drawn
        for (const a of d.nodes)
          for (const b of d.nodes) {
            if (a.pos!.x - b.pos!.x > 45 * unit) expect(s.nodes[a.id]!.x).toBeGreaterThan(s.nodes[b.id]!.x);
            if (a.pos!.y - b.pos!.y > 45 * unit) expect(s.nodes[a.id]!.y).toBeGreaterThan(s.nodes[b.id]!.y);
          }
      }
  });
  it('keeps symbols apart and wires out of them, whatever the positions', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = modelOf(scattered(tangle(seed, 4 + (seed % 23)), seed));
      const bad = faults(m, layoutSheet(m)).filter((f) => !f.includes(' lies on ') && !f.includes('label') && !f.includes('title'));
      expect([seed, ...bad.slice(0, 5)]).toEqual([seed]);
    }
  });
  it('falls back to the automatic drawing when one position is missing', () => {
    const d = drawn(sample('commercial-service'), 1);
    delete d.nodes[0]!.pos;
    expect(check(d).source).toBe('auto');
  });
});
