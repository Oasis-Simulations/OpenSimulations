import { buildModel, Plant } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { emptyDrawing, Sink, type P } from '../src/drawing';
import { prune, type Graph, type Vertex } from '../src/find/graph';
import type { Sym } from '../src/find/shapes';
import { importFile } from '../src/index';
import { cb, circle, dxf, heavy, line, links, mainBus, panel, rect, runs, service, text, toDxf, toPdf, type Op } from './draw';

const kinds = ['pdf', 'dxf'] as const;
const read = (kind: (typeof kinds)[number], ops: Op[]) => importFile({ name: `a.${kind}`, data: kind === 'pdf' ? toPdf(ops) : toDxf(ops) });

describe.each(kinds)('a drawing as %s', (kind) => {
  it('reads a transformer whose high side is open, beside another service', async () => {
    const ops = [...service().filter((o) => !(o.k === 'text' && o.y < 60)).slice(1), text(500, 160, 'UTILITY'), line([500, 165], [500, 240])]; // prettier-ignore
    const { doc } = await read(kind, ops.filter((o) => !(o.k === 'line' && o.pts[0]![0] === 400 && o.pts[0]![1] === 60))); // prettier-ignore
    expect(runs(doc, 'T-1', doc.nodes.find((n) => n.type === 'bus')!.id)).toBe(true);
  });

  it('reads a short bar that is named as the utility', async () => {
    const { doc } = await read(kind, [
      ...[line([200, 120], [500, 120]), text(330, 112, 'UTILITY'), line([350, 120], [350, 200]), rect(344, 200, 12, 12), text(365, 208, 'CB1'), text(365, 220, '100 A')],
      ...[line([350, 212], [350, 290]), rect(320, 290, 60, 40), text(335, 310, 'LP-1')],
    ]);
    expect(links(doc)).toEqual(['CB1>LP-1', 'UTILITY>CB1']);
  });

  it('keeps the way back to the bus where it began', async () => {
    const { doc } = await read(kind, [...mainBus(), line([300, 260], [300, 330]), ...cb(300, 336, 'CB1', '100A/3P'), line([300, 342], [300, 420], [500, 420], [500, 342]), ...cb(500, 336, 'CB2', '100A/3P'), line([500, 330], [500, 260])]); // prettier-ignore
    const own = doc.edges.filter((e) => [e.from, e.to].includes('CB2'));
    expect(own).toHaveLength(2);
    expect(own.some((e) => [e.from, e.to].includes('MSB-1') && e.confidence! < 0.5)).toBe(true);
    expect(() => new Plant(buildModel(doc))).not.toThrow();
  });

  it('writes the name of a service beside its wire once', async () => {
    const { doc } = await read(kind, [...service().filter((o) => !(o.k === 'text' && o.y < 60)), text(445, 54, 'UTILITY')]);
    const n = doc.nodes.find((x) => x.type === 'utility')!;
    expect([n.source?.text, n.name]).toEqual(['UTILITY', undefined]);
  });

  it('tells about a transformer without a wire beside the circuit, and not about one in a legend', async () => {
    const said = async (x: number, y: number) =>
      (await read(kind, [...service(), circle(x, y, 12), circle(x, y + 16, 12)])).issues.filter((i) => i.code === 'missed-symbol').map((i) => i.text);
    expect(await said(480, 290)).toEqual([expect.stringContaining('transformer')]);
    expect(await said(880, 520)).toEqual([]);
  });

  describe('with two boards of two mains', () => {
    const board = (x: number, bus: string, a: string, b: string): Op[] => [
      ...[x, x + 200].flatMap((at, i) => [
        text(at + 8, 62, `UTILITY ${bus[0]}${i + 1}`),
        line([at, 66], [at, 194]),
        ...cb(at, 200, i ? b : a, '800A/3P'),
        line([at, 206], [at, 260]),
      ]),
      heavy(x - 60, x + 260, 260),
      text(x + 60, 252, `${bus} 800A 480V`),
      line([x + 100, 260], [x + 100, 320]),
      ...panel(x + 100, 320, `L${bus}`),
    ];
    const both = (m: string, n: string, ...more: Op[]) =>
      read(kind, [...board(120, 'MSB', 'M-1', 'M-2'), ...board(600, 'NSB', 'N-1', 'N-2'), text(180, 204, m), text(660, 204, n), ...more]);
    const rules = (r: Awaited<ReturnType<typeof both>>) => r.doc.interlocks.map((k) => k.ids.join());
    const shut = (r: Awaited<ReturnType<typeof both>>) => new Plant(buildModel(r.doc)).apply({ cmd: 'switch.set', id: 'N-2', to: 'closed' });

    it('gives each pair its own rule, with the same words at both and a note about one', async () => {
      const r = await both('KEY INTERLOCK', 'KEY INTERLOCK');
      expect(rules(r)).toEqual(['M-1,M-2', 'N-1,N-2']);
      expect(shut(r)).toMatchObject({ ok: false });
      const noted = await both('KEY INTERLOCK', 'KEY INTERLOCK', text(120, 500, 'NOTES'), text(120, 516, '1. PROVIDE KEY INTERLOCK FOR M-1 AND M-2.'));
      expect(rules(noted)).toEqual(['M-1,M-2', 'N-1,N-2']);
    });

    it('holds nothing apart for the interlock of a door', async () => {
      const r = await both('KEY INTERLOCK', 'DOOR INTERLOCK');
      expect(rules(r)).toEqual(['M-1,M-2']);
      expect(shut(r)).toMatchObject({ ok: true });
    });
  });
});

it('keeps the cables and the doubt of every wire past a row of meters', () => {
  const sym = (kind: Sym['kind'], y: number, what: string = kind): Vertex => ({ sym: { kind, what, box: [90, y, 110, y + 20], sure: 0.9, words: [] }, text: [] });
  const wire = (a: number, b: number, y0: number, y1: number, n: number, sure: number) => ({ a, b, pa: [100, y0] as P, pb: [100, y1] as P, sure, wires: [n] });
  const g: Graph = {
    v: [sym('utility', 0), sym('aux', 100, 'meter'), sym('aux', 200, 'meter'), sym('load', 300)],
    links: [wire(0, 1, 20, 100, 0, 0.92), wire(1, 2, 120, 200, 1, 0.45), wire(2, 3, 220, 300, 2, 0.92)],
    left: [],
    open: [],
  };
  prune(g, 8);
  expect(g.links).toEqual([expect.objectContaining({ a: 0, b: 3, sure: 0.45, wires: [0, 1, 2] })]);
});

describe('the geometry of a file', () => {
  it('gives a filled bar and the next stroke numbers of their own', () => {
    const d = emptyDrawing(100, 100);
    const ink = { w: 1, dash: false, color: 0, fillColor: 0 };
    const sink = new Sink(d);
    sink.path([0, 0], [{ to: [10, 0] }, { to: [10, 1] }, { to: [0, 1] }], true, { ...ink, stroke: false, fill: true });
    sink.path([0, 20], [{ to: [10, 20] }], false, { ...ink, stroke: true, fill: false });
    expect(d.segs).toHaveLength(2);
    expect(d.segs[0]!.path).not.toBe(d.segs[1]!.path);
  });

  const shapes: [string, string][] = [
    ['ARC', dxf([0, 'ARC'], [10, 500], [20, 500], [40, 50], [50, 0], [51, 180])],
    ['ELLIPSE', dxf([0, 'ELLIPSE'], [10, 500], [20, 500], [11, 60], [21, 0], [40, 0.4], [41, 0], [42, 6.283])],
    ['SPLINE', dxf([0, 'SPLINE'], [11, 450], [21, 480], [11, 500], [21, 530], [11, 550], [21, 480])],
    ['SOLID', dxf([0, 'SOLID'], [10, 450], [20, 450], [11, 550], [21, 450], [12, 450], [22, 520], [13, 550], [23, 520])],
    ['HATCH', dxf([0, 'HATCH'], [2, 'SOLID'], [70, 1], [91, 1], [92, 1], [93, 1], [72, 2], [10, 500], [20, 500], [40, 50], [50, 0], [51, 360], [73, 1])],
  ];
  it.each(shapes)('finds the place of a lone %s, and of one apart from the lines', async (_, ents) => {
    const { readDxf } = await import('../src/read/dxf');
    const { Budget } = await import('../src/limits');
    const parts = async (ops: Op[]) => {
      const { drawing: d } = await readDxf(toDxf(ops, '', ents), new Budget());
      return d.segs.length + d.arcs.length + d.circles.length + d.fills.length;
    };
    const alone = await parts([]);
    expect(alone).toBeGreaterThan(0);
    expect(await parts([line([100, 650], [140, 650])])).toBe(alone + 1);
  });

  it('leaves out a block that stands in a schedule', async () => {
    const block = dxf([0, 'BLOCK'], [2, 'BREAKER'], [10, 0], [20, 0]) + dxf([0, 'LINE'], [10, -5], [20, -5], [11, 5], [21, 5]) + dxf([0, 'ENDBLK']);
    const put = (x: number, y: number, tag: string) => dxf([0, 'INSERT'], [66, 1], [2, 'BREAKER'], [10, x], [20, y], [0, 'ATTRIB'], [10, x + 10], [20, y], [40, 8], [2, 'TAG'], [1, tag], [70, 0], [0, 'SEQEND']); // prettier-ignore
    const small = [text(420, 46, 'UTILITY'), line([400, 60], [400, 174]), ...cb(400, 180, 'CB-1', '400A/3P'), line([400, 186], [400, 260]), ...panel(400, 260, 'LP1')];
    const rows = [65, 80, 95, 110, 125, 140, 155, 170, 185];
    const table = [
      ...[rect(760, 30, 200, 180), text(800, 44, 'PANEL LP-1 SCHEDULE'), line([830, 50], [830, 210]), line([890, 50], [890, 210])],
      ...rows.flatMap((y) => [line([760, y], [960, y]), text(780, y - 3, 'LIGHTING', 7), text(900, y - 3, '20A/1P', 7)]),
    ];
    const { doc } = await importFile({ name: 'a.dxf', data: toDxf([...small, ...table], block, put(860, 570, 'CB-9') + put(560, 400, 'CB-8')) });
    const ids = doc.nodes.map((n) => n.id);
    expect(ids).not.toContain('CB-9');
    expect(ids).toEqual(expect.arrayContaining(['CB-1', 'CB-8']));
  });
});
