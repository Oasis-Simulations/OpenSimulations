/** Which way the power runs, and what the reader says about a symbol it did not find. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { importFile } from '../src/index';
import { circle, line, rect, text, toPdf, type Op } from './draw';

const cb = (x: number, y: number, ...words: string[]): Op[] => [rect(x - 6, y - 6, 12, 12), ...words.map((s, i) => text(x + 12, y - 2 + 11 * i, s))];
const heavy = (x0: number, x1: number, y: number): Op => ({
  k: 'line',
  w: 4,
  pts: [
    [x0, y],
    [x1, y],
  ],
});
const panel = (x: number, y: number, name: string): Op[] => [rect(x - 25, y, 50, 26), text(x - 12, y + 16, name)];
const feeder = (x: number, y: number, name: string): Op[] => [line([x, y], [x, y + 54]), ...cb(x, y + 60, '100A/3P'), line([x, y + 66], [x, y + 140]), ...panel(x, y + 140, name)];
const coils = (x: number, y: number, ...words: string[]): Op[] => [circle(x, y - 7, 11), circle(x, y + 7, 11), ...words.map((s, i) => text(x + 18, y - 6 + 11 * i, s))];
const read = async (ops: Op[]) => importFile({ name: 'a.pdf', data: toPdf(ops) });
const runs = (d: OneLine, from: string, to: string): boolean => {
  const seen = new Set([from]);
  for (const id of seen) d.edges.filter((e) => e.from === id).forEach((e) => seen.add(e.to));
  return seen.has(to);
};

describe('the direction of a connection', () => {
  it('comes from the high side of a transformer that has no service drawn over it', async () => {
    const r = await read([
      ...coils(200, 120, 'T-1', '13.8 kV / 480 V', '1000 KVA'),
      line([200, 138], [200, 194]),
      ...cb(200, 200, 'M-1', '1200A/3P'),
      line([200, 206], [200, 260]),
      heavy(120, 700, 260),
      text(300, 252, 'MSB-1 1200A 480V'),
      ...[260, 400, 540].flatMap((x, i) => feeder(x, 260, `LP-${i + 1}`)),
    ]);
    expect(runs(r.doc, 'T-1', 'LP-3')).toBe(true);
    const source = r.doc.nodes.find((n) => n.type === 'utility')!;
    expect(runs(r.doc, source.id, 'LP-1')).toBe(true);
    // it stands nowhere on the drawing, so a person has to agree
    expect(r.issues.some((i) => i.severity === 'warning' && i.ids.includes(source.id))).toBe(true);
  });

  it('runs out of a bus that only generators feed', async () => {
    const side = (x: number, n: number): Op[] => [
      text(x + 8, 62, `UTILITY ${n}`),
      line([x, 66], [x, 194]),
      ...cb(x, 200, `UM-${n}`, '800A/3P'),
      line([x, 206], [x, 300]),
      heavy(x - 60, x + 60, 300),
      text(x - 58, 292, `SWBD-${n}`),
      ...feeder(x - 40, 300, `LP-${n}A`),
      ...feeder(x + 40, 300, `LP-${n}B`),
    ];
    const r = await read([
      ...side(120, 1),
      ...side(660, 2),
      line([180, 300], [230, 300]),
      ...cb(236, 300, 'GM-1'),
      line([242, 300], [300, 300]),
      heavy(300, 480, 300),
      text(350, 316, 'PSG-1'),
      line([480, 300], [544, 300]),
      ...cb(550, 300, 'GM-2'),
      line([556, 300], [600, 300]),
      ...[340, 440].flatMap((x, i) => [
        circle(x, 80, 14),
        text(x - 3, 84, 'G'),
        text(x + 18, 80, `GEN-${i + 1}`),
        line([x, 94], [x, 194]),
        ...cb(x, 200, `52G-${i + 1}`),
        line([x, 206], [x, 300]),
      ]),
    ]);
    expect(runs(r.doc, 'GEN-1', 'LP-1A')).toBe(true);
    expect(runs(r.doc, 'GEN-2', 'LP-2B')).toBe(true);
    expect(runs(r.doc, 'UM-1', 'GM-1')).toBe(false);
  });

  it('knows a generator by its name, and the fan of its room by its own', async () => {
    const r = await read([
      text(208, 62, 'UTILITY'),
      line([200, 66], [200, 194]),
      ...cb(200, 200, 'M-1', '800A/3P'),
      line([200, 206], [200, 260]),
      heavy(120, 760, 260),
      text(300, 252, 'MSB-1 800A 480V'),
      ...feeder(280, 260, 'LP-1'),
      line([420, 260], [420, 314]),
      ...cb(420, 320, 'GB-1', '400A/3P'),
      line([420, 326], [420, 386]),
      circle(420, 400, 14),
      text(440, 396, 'GENERATOR #4'),
      text(440, 407, '2000 KW'),
      line([600, 260], [600, 314]),
      ...cb(600, 320, 'F-9', '20A/3P'),
      line([600, 326], [600, 386]),
      circle(600, 400, 14),
      text(596, 404, 'M'),
      text(620, 396, 'EF-9'),
      text(620, 407, 'GENERATOR ROOM EXHAUST FAN'),
    ]);
    expect(r.doc.nodes.filter((n) => n.type === 'generator')).toHaveLength(1);
    expect(runs(r.doc, 'GB-1', 'MSB-1')).toBe(true);
    expect(runs(r.doc, 'MSB-1', 'F-9')).toBe(true);
  });
});

describe('a symbol that was probably missed', () => {
  const board = (more: Op[]): Op[] => [
    text(208, 62, 'UTILITY'),
    line([200, 66], [200, 194]),
    ...cb(200, 200, 'M-1', '800A/3P'),
    line([200, 206], [200, 260]),
    heavy(120, 760, 260),
    text(300, 252, 'MSB-1 800A 480V'),
    ...feeder(280, 260, 'LP-1'),
    ...feeder(380, 260, 'LP-2'),
    ...more,
  ];
  it('is told by a breaker that feeds nothing', async () => {
    const r = await read(board([line([500, 260], [500, 314]), ...cb(500, 320, 'F-3', '100A/3P')]));
    expect(r.issues.filter((i) => i.code === 'dead-end')).toEqual([expect.objectContaining({ severity: 'warning', ids: ['F-3'] })]);
  });
  it('is not told by a spare', async () => {
    const r = await read(board([line([500, 260], [500, 314]), ...cb(500, 320, 'F-3', 'SPARE')]));
    expect(r.issues.filter((i) => i.code === 'dead-end')).toEqual([]);
  });
  it('is told by a name and a size that belong to nothing', async () => {
    const r = await read(board([text(560, 470, 'XFMR-7'), text(560, 481, '75 KVA')]));
    const told = r.issues.filter((i) => i.code === 'missed-text');
    expect(told).toHaveLength(1);
    expect(told[0]!.text).toContain('XFMR-7');
    expect(told[0]!.ids).toHaveLength(1);
  });
  it('is no reason to report a drawing that was read whole', async () => {
    const r = await read(board([]));
    expect(r.issues.filter((i) => ['dead-end', 'missed-text', 'mixed-feeders'].includes(i.code))).toEqual([]);
  });
});

it('breakers whose wires run together on the page feed from their bus, and that is said', async () => {
  const r = await read([
    heavy(120, 700, 400),
    text(300, 416, 'DP-1 800A 480V'),
    ...[180, 280, 380, 480, 580].flatMap((x, i) => [line([x, 400], [x, 352]), ...cb(x, 346, '100A/3P', i % 2 ? 'SPARE' : 'LSI'), line([x, 340], [x, 250])]),
    line([180, 250], [580, 250]),
    line([380, 250], [380, 150]),
  ]);
  const cbs = r.doc.nodes.filter((n) => n.type === 'breaker').map((n) => n.id);
  expect(cbs).toHaveLength(5);
  for (const id of cbs) expect(runs(r.doc, 'DP-1', id)).toBe(true);
  const told = r.issues.find((i) => i.code === 'mixed-feeders')!;
  expect(told.ids).toEqual(expect.arrayContaining(cbs) as string[]);
});
