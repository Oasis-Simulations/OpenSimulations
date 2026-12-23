/** One small drawing for each habit that the reader has to know. The letters are 8 units high. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { importFile, type ImportResult } from '../src/index';
import { letterHeight } from '../src/find/words';
import { circle, line, pdfOps, rawPdf, rect, service, text, toDxf, toPdf, type Op } from './draw';

type P = [number, number];
const read = (ops: readonly Op[]): Promise<ImportResult> => importFile({ name: 'drawing.pdf', data: toPdf(ops) });
const type = (d: OneLine, id: string) => d.nodes.find((n) => n.id === id)?.type;
const joined = (d: OneLine, a: string, b: string) => d.edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
const busOf = (d: OneLine) => d.nodes.find((n) => n.type === 'bus' && n.rating?.a === 2000)!.id;
/** What stands on the page at this place. */
const at = (d: OneLine, x: number, y: number) =>
  d.nodes.find((n) => {
    const b = n.source?.box;
    return !!b && x >= b[0] - 1 && x <= b[0] + b[2] + 1 && y >= b[1] - 1 && y <= b[1] + b[3] + 1;
  });
const arc = (x: number, y: number, r: number, from: number, to: number): Op =>
  line(
    ...Array.from(
      { length: 13 },
      (_, k): P => [x + r * Math.cos(((from + ((to - from) * k) / 12) * Math.PI) / 180), y + r * Math.sin(((from + ((to - from) * k) / 12) * Math.PI) / 180)],
    ),
  );

/** The service with one more feeder at x = 500: the bus, a symbol from y = 290 to `end`, and panel LP-9. */
const feeder = (symbol: Op[], end = 310, start = 290): Op[] => [
  ...service(),
  line([500, 240], [500, start]),
  ...symbol,
  line([500, end], [500, 420]),
  rect(475, 420, 50, 26),
  text(486, 436, 'LP-9'),
];
/** The service with something at the end of a wire at x = 500 behind a square breaker. */
const ending = (symbol: Op[]): Op[] => [
  ...service(),
  line([500, 240], [500, 294]),
  rect(494, 294, 12, 12),
  text(512, 298, 'CB-9'),
  text(512, 309, '100A/3P'),
  line([500, 306], [500, 420]),
  ...symbol,
];

describe('devices in a wire', () => {
  const holes = [circle(500, 288, 2.5), circle(500, 312, 2.5)];
  const cases: [string, Op[], number, number, string][] = [
    ['a box with a cross', [rect(490, 290, 20, 20), line([490, 290], [510, 310]), line([510, 290], [490, 310])], 290, 310, 'breaker'],
    ['a box with one slanted stroke', [rect(490, 290, 20, 20), line([490, 310], [510, 290])], 290, 310, 'breaker'],
    ['a box with a ring in the middle', [rect(490, 290, 20, 20), circle(500, 300, 3)], 290, 310, 'breaker'],
    ['two rings with a size beside them', [...holes, text(512, 296, 'CB-9'), text(512, 307, '100A/3P')], 285.5, 314.5, 'breaker'],
    ['two rings and nothing between', holes, 285.5, 314.5, 'switch'],
    ['a blade with a cross on its contact', [line([500, 312], [488, 290]), line([497, 285], [503, 291]), line([503, 285], [497, 291])], 288, 312, 'breaker'],
  ];
  it.each(cases)('%s', async (_name, symbol, start, end, want) => {
    const { doc } = await read(feeder(symbol, end, start));
    const it = at(doc, 500, 300);
    expect(it?.type).toBe(want);
    expect(joined(doc, busOf(doc), it!.id)).toBe(true);
    expect(joined(doc, it!.id, 'LP-9')).toBe(true);
  });

  it('rings made of short straight pieces are rings', async () => {
    const ring = (y: number) => line(...Array.from({ length: 9 }, (_, k): P => [500 + 2.6 * Math.cos((k * Math.PI) / 4), y + 2.6 * Math.sin((k * Math.PI) / 4)]));
    const { doc } = await read(feeder([ring(288), ring(312), text(512, 296, 'CB-9'), text(512, 307, '100A/3P')], 314.6, 285.4));
    expect(type(doc, 'CB-9')).toBe('breaker');
    expect(joined(doc, 'CB-9', 'LP-9')).toBe(true);
  });

  it('a small case around a switch is not a wire around it', async () => {
    const { doc } = await read(feeder([line([500, 312], [489, 291]), rect(482, 280, 34, 42)], 312, 288));
    const s = at(doc, 497, 300);
    expect(s?.type).toBe('switch');
    expect(joined(doc, s!.id, 'LP-9')).toBe(true);
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(false);
  });

  it('the tails of a current transformer are not a contact', async () => {
    const { doc } = await read(feeder([line([500, 290], [500, 310]), arc(500, 296, 4, -90, 90), arc(500, 304, 4, -90, 90)]));
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(true);
  });

  it('two plates of different length beside a plus sign are a battery', async () => {
    const { doc } = await read(
      ending([line([490, 420], [510, 420]), line([495, 425], [505, 425]), line([490, 430], [510, 430]), line([495, 435], [505, 435]), text(514, 424, '+')]),
    );
    expect(at(doc, 500, 428)?.type).toBe('battery');
  });
});

describe('what hangs at the end of a wire', () => {
  const cases: [string, Op[], P, string, string | undefined][] = [
    ['a circle with its power', [circle(500, 432, 12), text(494, 435, '5HP', 6)], [500, 432], 'load', 'motor'],
    ['a circle with a cross', [circle(500, 430, 10), line([493, 423], [507, 437]), line([507, 423], [493, 437])], [500, 430], 'load', 'lighting'],
    ['a socket outlet', [rect(488, 420, 24, 20), circle(495, 430, 2.5), circle(505, 430, 2.5)], [500, 430], 'load', 'generic'],
    [
      'a circle with one letter and a load beside it',
      [circle(500, 432, 12), text(497, 435, 'F'), text(518, 430, 'EXHAUST FAN'), text(518, 441, '3 HP')],
      [500, 432],
      'load',
      undefined,
    ],
  ];
  it.each(cases)('%s', async (_name, symbol, place, want, load) => {
    const { doc } = await read(ending(symbol));
    const n = at(doc, ...place);
    expect(n?.type).toBe(want);
    if (load) expect(n?.load).toBe(load);
    expect(joined(doc, 'CB-9', n!.id)).toBe(true);
  });

  it('a ladder of even rungs is a panel', async () => {
    const rungs = Array.from({ length: 6 }, (_, i) => line([475, 430 + 10 * i], [525, 430 + 10 * i]));
    const { doc } = await read(ending([line([500, 420], [500, 480]), ...rungs]));
    expect(at(doc, 480, 450)?.type).toBe('panel');
  });

  it.each([
    ['a case with a row of device numbers', [rect(470, 420, 60, 40), text(476, 432, '50'), text(500, 432, '51'), text(476, 450, '27'), text(500, 450, '59')]],
    ['a bar for ground', [rect(485, 420, 30, 14), text(490, 430, 'GND')]],
  ] as [string, Op[]][])('%s is no load', async (_name, symbol) => {
    const { doc } = await read(ending(symbol));
    expect(at(doc, 500, 428)).toBeUndefined();
  });

  it('words along the last piece of a wire say where it goes', async () => {
    const { doc } = await read([...ending([]), text(506, 398, 'TO PUMP HOUSE')]);
    const n = doc.nodes.find((x) => /PUMP HOUSE/.test(x.source?.text ?? ''));
    expect(n?.type).toBe('load');
    expect(joined(doc, 'CB-9', n!.id)).toBe(true);
  });
});

describe('a bus', () => {
  const cb = (x: number, y: number, tag: string): Op[] => [rect(x - 6, y - 6, 12, 12), text(x + 10, y - 2, tag), text(x + 10, y + 9, '100A/3P')];
  const load = (x: number, y: number, tag: string): Op[] => [rect(x - 22, y, 44, 24), text(x - 14, y + 15, tag)];
  /** a bar no heavier than the wires, below a breaker CB-0 */
  const thin = (bar: Op[]): Op[] => [
    text(320, 46, 'UTILITY'),
    text(320, 57, '480 V, 3 PH'),
    line([300, 60], [300, 94]),
    ...cb(300, 100, 'CB-0'),
    line([300, 106], [300, 160]),
    ...bar,
    ...[160, 300, 440].flatMap((x, i) => [line([x, 160], [x, 214]), ...cb(x, 220, `CB-${i + 1}`), line([x, 226], [x, 280]), ...load(x, 280, `LP-${i + 1}`)]),
  ];
  const good = (d: OneLine, id: string) => ['CB-0', 'CB-1', 'CB-2', 'CB-3'].every((x) => joined(d, id, x));

  it('may be as thin as a wire when it stands out past its feeders', async () => {
    const { doc, issues } = await read(thin([line([130, 160], [470, 160])]));
    const bus = doc.nodes.filter((n) => n.type === 'bus');
    expect(bus).toHaveLength(1);
    expect(good(doc, bus[0]!.id)).toBe(true);
    expect(issues.some((i) => i.code === 'guessed-bus')).toBe(false);
  });

  it('may be a level line with dots where the feeders leave', async () => {
    const { doc, issues } = await read(thin([line([160, 160], [440, 160]), ...[160, 300, 440].map((x) => circle(x, 160, 2, true))]));
    const bus = doc.nodes.filter((n) => n.type === 'bus');
    expect(bus).toHaveLength(1);
    expect(good(doc, bus[0]!.id)).toBe(true);
    expect(issues.some((i) => i.code === 'guessed-bus')).toBe(false);
  });

  it('is not a heavy cable from one device to the next', async () => {
    const run: Op[] = [
      line([300, 60], [300, 94]),
      text(320, 46, 'UTILITY'),
      ...cb(300, 100, 'CB-0'),
      { k: 'line', w: 3, pts: [[300, 106], [300, 214]] },
      ...[130, 150, 170, 190].map((y) => line([300, y], [324, y])),
      ...cb(300, 220, 'CB-1'),
      line([300, 226], [300, 280]),
      ...load(300, 280, 'LP-1'),
    ]; // prettier-ignore
    const { doc } = await read(run);
    expect(doc.nodes.some((n) => n.type === 'bus')).toBe(false);
    expect(joined(doc, 'CB-0', 'CB-1')).toBe(true);
  });

  it('keeps two feeders apart that leave it opposite each other, with a dot on the bar', async () => {
    const up: Op[] = [line([260, 240], [260, 206]), ...cb(260, 200, 'CB-7'), line([260, 194], [260, 164]), ...load(260, 140, 'LP-7')];
    const { doc } = await read([...service().filter((o) => !(o.k === 'text' && o.x === 210)), text(560, 232, 'MSB 2000A 480V'), ...up, circle(260, 240, 3, true)]);
    expect(joined(doc, busOf(doc), 'CB-7')).toBe(true);
    expect(joined(doc, busOf(doc), 'CB-1')).toBe(true);
    expect(joined(doc, 'CB-7', 'CB-1')).toBe(false);
  });

  it('may be a filled outline with a few points too many', async () => {
    const ops = service().filter((o) => !(o.k === 'line' && o.w === 4));
    const bar = '200 462 m 450 462 l 700 462 l 700 458 l 450 458 l 200 458 l h f';
    const { doc } = await importFile({ name: 'drawing.pdf', data: rawPdf([`${pdfOps(ops)}\n${bar}`]) });
    expect(['CB-M', 'CB-1', 'CB-2'].every((x) => joined(doc, busOf(doc), x))).toBe(true);
  });
});

describe('wires', () => {
  it('a slanted piece between two wires joins them', async () => {
    const { doc } = await read([
      ...service(),
      line([500, 240], [500, 330]),
      line([500, 330], [530, 350]),
      line([530, 350], [530, 420]),
      rect(505, 420, 50, 26),
      text(516, 436, 'LP-9'),
    ]);
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(true);
  });

  it('a dashed boundary through a dot carries nothing', async () => {
    const { doc } = await read([...feeder([line([500, 290], [500, 310])]), rect(150, 340, 580, 330, true), circle(500, 340, 2, true), circle(400, 340, 2, true)]);
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(true);
    expect(joined(doc, 'CB-2', 'LP-9')).toBe(false);
    expect(joined(doc, 'CB-2', 'P-1')).toBe(true);
  });

  it('a wire that stops short of a device is joined, and the join is marked as a guess', async () => {
    const { doc, issues } = await read(
      feeder([circle(500, 288, 2.5), circle(500, 312, 2.5), line([500, 312], [488, 292]), text(512, 296, 'SW-9'), text(512, 307, '100A')], 312, 270),
    );
    const bus = busOf(doc);
    expect(joined(doc, bus, 'SW-9')).toBe(true);
    expect(issues.find((i) => i.code === 'guessed-connection' && i.ids.includes('SW-9'))?.ids).toContain(bus);
  });
});

describe('where the power comes from', () => {
  const chain = (top: Op[]): Op[] => [...top, ...service().filter((o) => !(o.k === 'text' && o.y < 60))];
  it('a wire from the top with nothing written on it is a guessed utility', async () => {
    const { doc, issues } = await read(
      chain([]).filter((o) => !((o.k === 'circle' && o.x === 620) || (o.k === 'text' && o.x >= 600 && o.x < 700 && o.y > 370) || (o.k === 'line' && o.pts[0]![0] === 606))),
    );
    const u = doc.nodes.find((n) => n.type === 'utility')!;
    expect(joined(doc, u.id, 'T-1')).toBe(true);
    expect(issues.some((i) => i.ids.includes(u.id) && i.code === 'guessed-type')).toBe(true);
  });

  it('a plain circle is what its label says', async () => {
    const { doc } = await read(chain([circle(400, 48, 12), text(420, 46, 'UTILITY'), text(420, 57, '13.8 kV, 3 PH')]));
    expect(at(doc, 400, 48)?.type).toBe('utility');
  });

  it('AC in a circle is a source', async () => {
    const { doc } = await read(chain([circle(400, 48, 12), text(393, 51, 'AC')]));
    expect(at(doc, 400, 48)?.type).toBe('utility');
  });

  it('the service passes through a revenue meter', async () => {
    const meter = service().flatMap((o) =>
      o.k === 'line' && o.pts[0]![1] === 60 ? [line([400, 60], [400, 70]), circle(400, 80, 10), text(397, 83, 'M', 6), line([400, 90], [400, 104])] : [o],
    );
    const { doc } = await read(meter);
    const u = doc.nodes.find((n) => n.type === 'utility')!;
    expect(joined(doc, u.id, 'T-1')).toBe(true);
  });
});

describe('names', () => {
  it('letters on top of ratings are the tag of the device, not of its lineup', async () => {
    const ops = service().map((o) => (o.k === 'text' && o.s === 'CB-M' ? { ...o, s: 'DM' } : o));
    const { doc } = await read(ops);
    expect(type(doc, 'DM')).toBe('breaker');
  });

  it('an outline around the blocks of a lineup is not a panel', async () => {
    const block = (n: string, body: string) => `0\nBLOCK\n2\n${n}\n10\n0\n20\n0\n${body}0\nENDBLK\n`;
    const box = '0\nLINE\n10\n-6\n20\n-6\n11\n6\n21\n6\n';
    const put = (y: number, tag: string) => `0\nINSERT\n66\n1\n2\nBREAKER\n10\n560\n20\n${y}\n0\nATTRIB\n10\n575\n20\n${y}\n40\n8\n2\nTAG\n1\n${tag}\n70\n0\n0\nSEQEND\n`;
    const ops = [
      ...service(),
      line([560, 240], [560, 294]),
      line([560, 306], [560, 334]),
      line([560, 346], [560, 366]),
      rect(500, 270, 130, 90, true),
      text(506, 282, 'DP-1 480V'),
    ];
    const { doc } = await importFile({ name: 'drawing.dxf', data: toDxf(ops, block('BREAKER', box), put(400, 'D1') + put(360, 'D2')) });
    expect(type(doc, 'D1')).toBe('breaker');
    expect(type(doc, 'D2')).toBe('breaker');
    expect(doc.nodes.some((n) => n.type === 'panel' && /DP-1/.test(n.id))).toBe(false);
  });
});

describe('doubt', () => {
  it('has a place on the drawing for everything it names', async () => {
    const { doc, issues } = await read(ending([circle(500, 436, 16)]));
    const byId = new Map(doc.nodes.map((n) => [n.id, n]));
    const named = issues.flatMap((i) => i.ids);
    expect(named.length).toBeGreaterThan(0);
    for (const id of named) expect(byId.get(id)?.source?.box ?? doc.assemblies.find((a) => a.id === id)).toBeDefined();
  });

  it('is raised for a load in the middle of a circuit and for a bus without a name or feeders', async () => {
    const { doc, issues } = await read(feeder([rect(470, 290, 60, 20), text(476, 303, 'HEATER')]));
    const n = at(doc, 500, 300)!;
    expect(n.type).toBe('load');
    expect(issues.some((i) => i.ids.includes(n.id) && i.code !== 'no-tag')).toBe(true);
  });

  it('pieces of wire between small symbols are not a dashed line', async () => {
    const y = [270, 300, 330];
    const rings = y.map((v) => circle(500, v, 9));
    const { doc, issues } = await read([
      ...service(),
      line([500, 240], [500, 261]),
      line([500, 279], [500, 291]),
      line([500, 309], [500, 321]),
      line([500, 339], [500, 420]),
      ...rings,
      rect(475, 420, 50, 26),
      text(486, 436, 'LP-9'),
    ]);
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(true);
    expect(issues.some((i) => i.code === 'guessed-connection')).toBe(false);
  });
});

describe('how a drawing program writes its ink', () => {
  /** filled triangles, as page operators */
  const solid = (list: P[][]) => list.map((t) => `${t.map((p, i) => `${p[0].toFixed(3)} ${(700 - p[1]).toFixed(3)} ${i ? 'l' : 'm'}`).join(' ')} h f`).join('\n');
  const plot = (ops: readonly Op[], ink: P[][]) => importFile({ name: 'drawing.pdf', data: rawPdf([`${pdfOps(ops)}\n${solid(ink)}`]) });
  const bar = (x0: number, y0: number, x1: number, y1: number): P[][] => [
    [[x0, y0], [x1, y0], [x1, y1]],
    [[x0, y0], [x1, y1], [x0, y1]],
  ]; // prettier-ignore
  /** a ring drawn with a wide pen, cut into triangles */
  const band = (x: number, y: number, r: number, hole: number): P[][] =>
    Array.from({ length: 12 }, (_, k) => {
      const at = (q: number, i: number): P => [x + q * Math.cos((i * Math.PI) / 6), y + q * Math.sin((i * Math.PI) / 6)];
      return [
        [at(r, k), at(r, k + 1), at(hole, k)],
        [at(hole, k), at(r, k + 1), at(hole, k + 1)],
      ];
    }).flat();

  it('two slim triangles are one wide line', async () => {
    const { doc } = await plot(
      service().filter((o) => !(o.k === 'line' && o.w === 4)),
      bar(200, 238, 700, 242),
    );
    expect(['CB-M', 'CB-1', 'CB-2'].every((x) => joined(doc, busOf(doc), x))).toBe(true);
  });

  it('a solid area cut into strips is not a stack of lines', async () => {
    const strips = Array.from({ length: 8 }, (_, i) => bar(460, 290 + 3 * i, 540, 293 + 3 * i)).flat();
    const { doc } = await plot(feeder([], 314), strips);
    expect(doc.nodes.filter((n) => n.type === 'bus')).toHaveLength(1);
  });

  it('a small band of triangles is a dot where two lines meet', async () => {
    const { doc } = await plot(service(), band(400, 380, 2, 1.5));
    const plain = (await read([...service(), circle(400, 380, 2, true)])).doc;
    const links = (d: OneLine) => d.edges.map((e) => [e.from, e.to].sort().join('|')).sort();
    expect(links(doc)).toEqual(links(plain));
    expect(links(doc)).not.toEqual(links((await read(service())).doc));
  });

  it('a large band of triangles is a ring', async () => {
    const { doc } = await plot(feeder([text(512, 296, 'CB-9'), text(512, 307, '100A/3P')], 316, 284), [...band(500, 288, 4, 3), ...band(500, 312, 4, 3)]);
    expect(type(doc, 'CB-9')).toBe('breaker');
    expect(joined(doc, 'CB-9', 'LP-9')).toBe(true);
  });

  it('chevrons with rounded tips are still the plugs of a breaker', async () => {
    const r = 1.5;
    const q = r * Math.SQRT1_2;
    const tip = (y: number, s: 1 | -1): Op[] => [
      line([493, y - 7 * s], [500 - q, y - q * s]),
      line([507, y - 7 * s], [500 + q, y - q * s]),
      arc(500, y - r * Math.SQRT2 * s, r, s > 0 ? 135 : -135, s > 0 ? 45 : -45),
    ];
    const { doc } = await read(feeder([...tip(285, 1), ...tip(315, -1), arc(494, 300, 13, -62, 62), text(516, 298, 'CB-9'), text(516, 309, '100A/3P')], 322, 278));
    expect(joined(doc, busOf(doc), 'CB-9')).toBe(true);
    expect(joined(doc, 'CB-9', 'LP-9')).toBe(true);
    expect(doc.nodes).toHaveLength((await read(service())).doc.nodes.length + 2);
  });

  it('a figure in a page of running text has its own letter size', () => {
    const row = (s: string, h: number, y: number) => ({ s, h, box: [0, y, s.length * h * 0.6, y + h], rot: 0 }) as unknown as Parameters<typeof letterHeight>[0][number];
    const prose = Array.from({ length: 40 }, (_, i) => row('A sentence of the report that runs from one margin to the other.', 9, 12 * i));
    const labels = Array.from({ length: 10 }, (_, i) => row(`CB-${i} 100A`, 5, 500 + 8 * i));
    expect(letterHeight([...prose, ...labels], 612, 792)).toBe(5);
    expect(letterHeight([...prose, ...labels.slice(0, 3)], 612, 792)).toBe(9);
  });
});

describe('habits of other offices', () => {
  it('a bus drawn from ring to ring is one bus, however many rings', async () => {
    const xs = Array.from({ length: 10 }, (_, i) => 230 + 45 * i);
    const rings = [260, 400].concat(xs.filter((x) => Math.abs(x - 260) > 15 && Math.abs(x - 400) > 15)).sort((a, b) => a - b);
    const stops = [200, ...rings, 700];
    const pieces = stops.slice(1).map((x, i): Op => ({ k: 'line', w: 3, pts: [[stops[i]! + (i ? 2 : 0), 240], [x - (x === 700 ? 0 : 2), 240]] })); // prettier-ignore
    const { doc } = await read([...service().filter((o) => !(o.k === 'line' && o.w === 4)), ...pieces, ...rings.map((x) => circle(x, 240, 2))]);
    expect(doc.nodes.filter((n) => n.type === 'bus')).toHaveLength(1);
    expect(['CB-M', 'CB-1', 'CB-2'].every((x) => joined(doc, busOf(doc), x))).toBe(true);
  });

  it('an open ring in the middle of a wire is a junction', async () => {
    const { doc } = await read(feeder([line([500, 310], [500, 338]), circle(500, 340, 2), line([502, 340], [560, 340]), line([560, 340], [560, 420]), rect(535, 420, 50, 26), text(546, 436, 'LP-8')], 342, 310).concat(line([500, 290], [500, 310]))); // prettier-ignore
    const bus = busOf(doc);
    expect(joined(doc, bus, 'LP-9')).toBe(true);
    expect(joined(doc, bus, 'LP-8')).toBe(true);
  });

  it.each([
    ['DG #1', 'generator'],
    ['GEN NO. 2', 'generator'],
    ['P1', 'load'],
    ['EF-2', 'load'],
    ['PUMP 3', 'load'],
  ])('%s in a circle is a %s', async (words, want) => {
    const { doc } = await read(ending([circle(500, 438, 18), text(500 - 1.7 * words.length, 440, words, 5)]));
    expect(at(doc, 500, 438)?.type).toBe(want);
  });

  it('a square with a letter in a power line is a breaker, one with a device number is not', async () => {
    const square = (s: string) => feeder([rect(492, 292, 16, 16), text(s.length > 1 ? 494 : 497, 304, s)], 308, 292);
    const { doc } = await read(square('C'));
    const n = at(doc, 500, 300)!;
    expect(n.type).toBe('breaker');
    expect(joined(doc, n.id, 'LP-9')).toBe(true);
    const other = (await read(square('27'))).doc;
    expect(at(other, 500, 300)?.type).not.toBe('breaker');
  });

  it('a box with a list of device numbers is a relay and no load', async () => {
    const { doc } = await read(ending([rect(465, 420, 70, 22), text(470, 434, '50, 51, 87, 27', 7)]));
    expect(at(doc, 500, 431)).toBeUndefined();
  });

  it('three equal contacts and one blade are a transfer switch', async () => {
    const { doc } = await read([
      ...service(),
      line([500, 240], [500, 287.5]),
      circle(500, 290, 2.5),
      circle(540, 290, 2.5),
      circle(520, 312, 2.5),
      line([519, 310], [502, 292]),
      line([540, 287.5], [540, 262], [746, 262]),
      circle(760, 262, 14),
      text(756, 266, 'G'),
      text(780, 260, 'GEN-9'),
      line([520, 314.5], [520, 420]),
      rect(495, 420, 50, 26),
      text(506, 436, 'LP-9'),
    ]);
    const n = at(doc, 520, 300)!;
    expect(n.type).toBe('ats');
    expect([busOf(doc), 'GEN-9', 'LP-9'].every((x) => joined(doc, n.id, x))).toBe(true);
  });

  it('the arc of a breaker may be wider than its gap', async () => {
    const { doc } = await read(feeder([arc(491.5, 300, 20, -55, 55)], 308, 292));
    const n = at(doc, 500, 300)!;
    expect(n.type).toBe('breaker');
    expect(joined(doc, busOf(doc), n.id)).toBe(true);
    expect(joined(doc, n.id, 'LP-9')).toBe(true);
  });

  it('a piece of heavy cable that branches off is not a second bus', async () => {
    const heavy = (...pts: P[]): Op => ({ k: 'line', w: 4, pts });
    const { doc } = await read([
      ...service(),
      heavy([500, 240], [500, 420]),
      rect(475, 420, 50, 26),
      text(486, 436, 'LP-9'),
      heavy([500, 330], [580, 330]),
      line([570, 330], [570, 420]),
      rect(545, 420, 50, 26),
      text(556, 436, 'LP-8'),
    ]);
    expect(doc.nodes.filter((n) => n.type === 'bus')).toHaveLength(1);
    expect(joined(doc, busOf(doc), 'LP-8')).toBe(true);
    expect(joined(doc, busOf(doc), 'LP-9')).toBe(true);
  });

  it('a panel schedule is a table, however its rows are drawn', async () => {
    const rows = Array.from({ length: 9 }, (_, i) => 66 + 16 * i);
    const table: Op[] = [
      rect(760, 30, 200, 180),
      text(800, 44, 'PANEL LP-1 SCHEDULE'),
      line([830, 50], [830, 210]),
      line([890, 50], [890, 210]),
      ...rows.flatMap((y) => [line([760, y], [855, y]), rect(855, y - 5, 10, 10), line([865, y], [960, y]), text(780, y - 3, 'LIGHTING', 7), text(900, y - 3, '20A/1P', 7)]),
    ];
    // the wire of the panel runs up to its schedule
    const { doc } = await read([...service(), line([690, 240], [690, 130], [760, 130]), ...table]);
    expect(doc.nodes.filter((n) => (n.source?.box?.[0] ?? 0) > 750).map((n) => n.id)).toEqual([]);
    expect(joined(doc, busOf(doc), 'CB-1')).toBe(true);
  });

  it('a border with open round corners keeps the drawing', async () => {
    const border = (m: number, r: number): Op[] => [
      line([m + r, m], [1000 - m - r, m]),
      line([m + r, 700 - m], [1000 - m - r, 700 - m]),
      line([m, m + r], [m, 700 - m - r]),
      line([1000 - m, m + r], [1000 - m, 700 - m - r]),
    ];
    const { doc } = await read([
      ...service(),
      ...border(20, 14),
      line([20, 645], [980, 645]),
      line([60, 645], [60, 680]),
      line([940, 645], [940, 680]),
      text(100, 665, 'SHEET E-1'),
    ]);
    expect(joined(doc, busOf(doc), 'CB-1')).toBe(true);
    expect(doc.nodes).toHaveLength((await read(service())).doc.nodes.length);
  });
});
