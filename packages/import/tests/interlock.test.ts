/** Interlocks, two sources on one bus, and names for devices without a tag. */
import type { OneLine, OneLineEdge, OneLineNode } from '@openline3d/core';
import { buildModel, Plant } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { allowed } from '../src/find/interlock';
import { importFile } from '../src/index';
import { settlePositions } from '../src/positions';
import { circle, line, rect, text, toDxf, toPdf, type Op } from './draw';

const cb = (x: number, y: number, ...words: string[]): Op[] => [rect(x - 6, y - 6, 12, 12), ...words.map((s, i) => text(x + 12, y - 2 + 11 * i, s))];
const heavy = (x0: number, x1: number, y: number): Op => ({
  k: 'line',
  w: 4,
  pts: [
    [x0, y],
    [x1, y],
  ],
});
const source = (x: number, name: string): Op[] =>
  name === 'G' ? [circle(x, 80, 14), text(x - 4, 84, 'G'), text(x + 20, 80, 'GEN-1'), text(x + 20, 91, '500 KW')] : [text(x + 8, 62, name), line([x, 66], [x, 94])];

/** Two sources on one bus with feeders. */
const twoOnOne = (more: Op[] = [], tags: [string, string] = ['M-1', 'M-2'], second = 'G'): Op[] => [
  ...source(200, 'UTILITY'),
  line([200, 90], [200, 174]),
  ...cb(200, 180, tags[0], '800A/3P'),
  line([200, 186], [200, 260]),
  ...source(600, second),
  line([600, 94], [600, 174]),
  ...cb(600, 180, tags[1], '800A/3P'),
  line([600, 186], [600, 260]),
  heavy(120, 700, 260),
  text(130, 252, 'MSB-1 800A 480V'),
  ...[160, 300, 440].flatMap((x, i) => [
    line([x, 260], [x, 314]),
    ...cb(x, 320, '100A', 'MCCB TP'),
    line([x, 326], [x, 400]),
    rect(x - 25, 400, 50, 26),
    text(x - 12, 416, `LP-${i + 1}`),
  ]),
  ...more,
];
const read = async (ops: Op[], kind: 'pdf' | 'dxf' = 'pdf') => importFile({ name: `a.${kind}`, data: kind === 'pdf' ? toPdf(ops) : toDxf(ops) });
const open = (d: OneLine) => d.nodes.filter((n) => n.normal === 'open').map((n) => n.id);
const live = (d: OneLine) => {
  const s = new Plant(buildModel(d)).solution;
  return {
    critical: s.findings.filter((f) => f.severity === 'critical').map((f) => f.code),
    dead: d.nodes.filter((n) => n.type === 'panel' && s.nodes[n.id]?.status !== 'energized').map((n) => n.id),
  };
};

describe('two sources on one bus', () => {
  it.each(['pdf', 'dxf'] as const)('never start both closed (%s)', async (kind) => {
    const r = await read(twoOnOne(), kind);
    expect(open(r.doc)).toEqual(['M-2']);
    expect(r.issues.find((i) => i.code === 'starts-open')).toMatchObject({
      severity: 'warning',
      ids: expect.arrayContaining(['M-1', 'M-2']) as string[],
      text: expect.stringContaining('M-2 starts open') as string,
    });
    expect(live(r.doc)).toEqual({ critical: [], dead: [] });
  });
  it('stay closed when the drawing says so, and that is said', async () => {
    const r = await read(twoOnOne([text(212, 204, 'N.C.'), text(612, 204, 'N.C.')]));
    expect(open(r.doc)).toEqual([]);
    expect(r.issues.some((i) => i.code === 'two-sources' && i.ids.includes('M-1') && i.ids.includes('M-2'))).toBe(true);
  });
});

describe('a drawn interlock', () => {
  const rule = { kind: 'max-closed', max: 1, ids: ['M-1', 'M-2'] };
  const cases: [string, Op[]][] = [
    [
      'on a dashed line between the devices',
      [
        {
          k: 'line',
          dash: true,
          pts: [
            [206, 180],
            [594, 180],
          ],
        },
        text(330, 174, 'ELECTRICAL + MECHANICAL INTERLOCK'),
      ],
    ],
    ['as words between the devices', [text(350, 184, 'KEY INTERLOCK')]],
    ['as one key at both devices', [text(180, 196, 'K1'), text(580, 196, 'K1')]],
    [
      'in a numbered note',
      [
        text(120, 500, 'NOTES'),
        text(120, 516, '1. ALL WORK BY OTHERS.'),
        text(120, 528, '2. BREAKERS M-1 AND M-2 ARE KEY INTERLOCKED SO'),
        text(133, 540, 'THAT THEY CANNOT BE CLOSED AT THE SAME TIME.'),
      ],
    ],
  ];
  it.each(cases)('%s becomes a rule', async (_, ops) => {
    const r = await read(twoOnOne(ops));
    expect(r.doc.interlocks).toEqual([expect.objectContaining(rule)]);
    expect(r.issues.find((i) => i.code === 'interlock')).toMatchObject({ severity: 'warning', ids: ['M-1', 'M-2'] });
    expect(open(r.doc)).toEqual(['M-2']);
    // the plant refuses to close the second one
    const plant = new Plant(buildModel(r.doc));
    expect(plant.apply({ cmd: 'switch.set', id: 'M-2', to: 'closed' })).toMatchObject({ ok: false });
  });
  it('is reported when nobody can tell which devices it means', async () => {
    const r = await read(twoOnOne([text(120, 500, 'KEY INTERLOCK SEE DETAIL 4')], undefined, 'G').filter((o) => !(o.k === 'line' && o.pts[0]![0] === 600 && o.pts[0]![1] === 186)));
    expect(r.doc.interlocks).toEqual([]);
    expect(r.issues.find((i) => i.code === 'interlock-unclear')?.text).toContain('KEY INTERLOCK SEE DETAIL 4');
  });
  it('of a door is none between two sources', async () => {
    const r = await read(twoOnOne([text(720, 420, 'DOOR INTERLOCK')]));
    expect(r.doc.interlocks).toEqual([]);
  });
});

it.each([
  ['TWO OF THREE MAY BE CLOSED', 3, 2],
  ['ONLY ONE BREAKER CAN BE CLOSED', 2, 1],
  ['MAX. 2 CLOSED', 3, 2],
  ['CANNOT BE CLOSED AT THE SAME TIME', 2, 1],
  ['ANY 2 OUT OF 3', 3, 2],
  ['KEY INTERLOCKED', 2, null],
  ['1 OF 2', 3, null],
])('"%s" for %i devices', (s, of, want) => expect(allowed(s, of)).toBe(want));

describe('a device without a tag', () => {
  it('is named after its place, and never after its type', async () => {
    const r = await read(twoOnOne());
    const three = r.doc.nodes.filter((n) => n.rating?.a === 100);
    expect(three.map((n) => n.tag)).toEqual(['MSB-1/1', 'MSB-1/2', 'MSB-1/3']);
    expect(three.every((n) => n.name === 'MCCB TP')).toBe(true);
    for (const n of three) expect(r.issues.find((i) => i.code === 'no-tag' && i.ids[0] === n.id)?.text).toContain('made here');
  });
});

describe('starting positions of a net', () => {
  const node = (id: string, type: OneLineNode['type'], more: Partial<OneLineNode> = {}): OneLineNode => ({ id, type, ...more });
  const wires = (...list: string[]): OneLineEdge[] =>
    list.flatMap((l) => {
      const ids = l.split(' ');
      return ids.slice(1).map((to, i) => ({ id: `${ids[i]}-${to}`, from: ids[i]!, to }));
    });
  const mtm = () => [node('U1', 'utility'), node('U2', 'utility'), node('M1', 'breaker'), node('M2', 'breaker'), node('T', 'breaker'), node('A', 'bus'), node('B', 'bus')];
  const positions = (nodes: OneLineNode[], edges: OneLineEdge[]) => {
    const issues = settlePositions(nodes, edges, []);
    return { open: nodes.filter((n) => n.normal === 'open').map((n) => n.id), issues };
  };
  it('opens the tie of a main-tie-main, not a main', () => {
    expect(positions(mtm(), wires('U1 M1 A T B', 'U2 M2 B')).open).toEqual(['T']);
    expect(positions(mtm(), wires('U1 M1 A', 'U2 M2 B T A')).open).toEqual(['T']);
  });
  it('leaves a net alone that is right already', () => {
    const n = mtm();
    n[4]!.normal = 'open';
    expect(positions(n, wires('U1 M1 A T B', 'U2 M2 B'))).toMatchObject({ open: ['T'], issues: [] });
  });
  it('leaves generators on their common bus, and two paths from one source', () => {
    const gens = [node('G1', 'generator'), node('G2', 'generator'), node('C1', 'breaker'), node('C2', 'breaker'), node('A', 'bus')];
    expect(positions(gens, wires('G1 C1 A', 'G2 C2 A')).open).toEqual([]);
    const loop = [node('U', 'utility'), node('H', 'bus'), node('C1', 'breaker'), node('C2', 'breaker'), node('A', 'bus')];
    expect(positions(loop, wires('U H C1 A', 'H C2 A')).open).toEqual([]);
  });
  it('says it when no device can keep two sources apart', () => {
    const r = positions([node('U1', 'utility'), node('U2', 'utility'), node('A', 'bus')], wires('U1 A', 'U2 A'));
    expect(r.open).toEqual([]);
    expect(r.issues.map((i) => i.code)).toEqual(['two-sources']);
  });
  it('ends on a net that runs in a ring', () => {
    const ring = [node('U', 'utility'), node('A', 'bus'), node('B', 'bus'), node('C', 'breaker'), node('D', 'breaker')];
    expect(positions(ring, wires('U A C B D A')).open).toEqual([]);
  });
});
