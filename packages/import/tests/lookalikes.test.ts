/** Marks that look like wires or symbols and are none, and symbols that are drawn in an unusual way. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { importFile } from '../src/index';
import { circle, line, rect, text, toPdf, type Op } from './draw';

const cb = (x: number, y: number, ...words: string[]): Op[] => [rect(x - 6, y - 6, 12, 12), ...words.map((s, i) => text(x + 12, y - 2 + 11 * i, s))];
const heavy = (x0: number, x1: number, y: number): Op => ({ k: 'line', w: 4, pts: [[x0, y], [x1, y]] }); // prettier-ignore
const panel = (x: number, y: number, name: string): Op[] => [rect(x - 25, y, 50, 26), text(x - 12, y + 16, name)];
/** a breaker under the bus with a lead of 74 below it */
const branch = (x: number, tag: string): Op[] => [line([x, 260], [x, 314]), ...cb(x, 320, tag, '100A/3P'), line([x, 326], [x, 400])];
const feeder = (x: number, name: string): Op[] => [...branch(x, `F-${name}`), ...panel(x, 400, name)];
const board = (...more: Op[]): Op[] => [
  text(208, 62, 'UTILITY'),
  line([200, 66], [200, 194]),
  ...cb(200, 200, 'M-1', '800A/3P'),
  line([200, 206], [200, 260]),
  heavy(120, 760, 260),
  text(300, 252, 'MSB-1 800A 480V'),
  ...feeder(260, 'LP-1'),
  ...feeder(380, 'LP-2'),
  ...more,
];
const read = (ops: Op[]) => importFile({ name: 'a.pdf', data: toPdf(ops) });
const runs = (d: OneLine, from: string, to: string): boolean => {
  const seen = new Set([from]);
  for (const id of seen) d.edges.filter((e) => e.from === id).forEach((e) => seen.add(e.to));
  return seen.has(to);
};
const names = (d: OneLine) => d.nodes.map((n) => n.tag ?? n.id);

describe('a line that carries nothing', () => {
  it('a cable note with a ring on each feeder does not join the feeders', async () => {
    const plain = await read(board());
    const r = await read(board(line([240, 370], [440, 370]), circle(260, 370, 4), circle(380, 370, 4), text(444, 373, '3C, 12 AWG')));
    expect(r.doc.nodes.length).toBe(plain.doc.nodes.length);
    expect(r.doc.edges.length).toBe(plain.doc.edges.length);
    expect(runs(r.doc, 'F-LP-1', 'LP-2')).toBe(false);
  });

  it('the dashed boundary of a lineup does not join the feeders that leave it', async () => {
    const plain = await read(board());
    const r = await read(board(rect(90, 180, 700, 190, true)));
    expect(r.doc.edges.length).toBe(plain.doc.edges.length);
    expect(runs(r.doc, 'F-LP-1', 'LP-2')).toBe(false);
    expect(runs(r.doc, 'F-LP-1', 'LP-1')).toBe(true);
  });

  it('a wire to a control system brings no power and makes no load', async () => {
    const r = await read(board(line([405, 413], [560, 413]), text(566, 416, 'TO SCADA')));
    const signal = await read(board(line([405, 413], [560, 413]), text(566, 416, 'SCADA ETHERNET')));
    for (const x of [r, signal]) expect(x.doc.nodes.filter((n) => /SCADA/.test(n.source?.text ?? '') && n.type === 'load' && (n.source?.confidence ?? 1) > 0.6)).toEqual([]);
    expect(names(signal.doc).some((n) => /SCADA/.test(n))).toBe(false);
  });
});

describe('another system on the same page', () => {
  const alarm: Op[] = [
    rect(820, 420, 90, 40),
    text(830, 444, 'FIRE ALARM PANEL'),
    line([865, 460], [865, 500]),
    rect(830, 500, 70, 26),
    text(834, 516, 'ANNUNCIATOR PANEL'),
    line([865, 526], [865, 560]),
    rect(830, 560, 70, 26),
    text(838, 576, 'TELEPHONE PANEL'),
  ];
  it('is left out, and the person is told', async () => {
    const r = await read(board(...alarm));
    expect(r.doc.nodes.filter((n) => /ALARM|ANNUN|TELEPHONE/.test(n.source?.text ?? ''))).toEqual([]);
    expect(r.issues.find((i) => i.code === 'other-system')?.text).toContain('ANNUNCIATOR PANEL');
    expect(runs(r.doc, 'M-1', 'LP-2')).toBe(true);
  });
  it('stays when it hangs on the plant: a fire alarm panel is a load like any other', async () => {
    const r = await read(board(...branch(520, 'F-9'), rect(480, 400, 80, 26), text(484, 416, 'FIRE ALARM FACP')));
    expect(r.issues.some((i) => i.code === 'other-system')).toBe(false);
    expect(r.doc.edges.some((e) => e.from === 'F-9')).toBe(true);
  });
});

describe('symbols drawn in an unusual way', () => {
  it('a filled ball at the end of a feeder with a pump under it is the pump', async () => {
    const r = await read(board(...branch(520, 'F-9'), circle(520, 407, 7, true), text(500, 428, 'PUMP P-9'), text(500, 439, '25 HP')));
    const p = r.doc.nodes.find((n) => n.type === 'load' && /P-9/.test(n.source?.text ?? ''));
    expect(p?.source?.box).toBeDefined();
    expect(runs(r.doc, 'F-9', p!.id)).toBe(true);
  });

  it('a name box divided by a line is one panel', async () => {
    const r = await read(board(...branch(520, 'F-9'), rect(490, 400, 60, 40), line([490, 418], [550, 418]), text(502, 413, 'PANEL'), text(514, 433, 'LP-9')));
    const below = r.doc.nodes.filter((n) => n.type === 'panel' && /LP-9|PANEL/.test(`${n.tag} ${n.source?.text}`));
    expect(below).toHaveLength(1);
    expect(runs(r.doc, 'F-9', below[0]!.id)).toBe(true);
  });

  it('a circle of two arcs that miss each other a little is one circle', async () => {
    const arc = (from: number, dx: number) =>
      Array.from({ length: 17 }, (_, i): [number, number] => [520 + dx + 14 * Math.cos(from + (Math.PI * i) / 16), 414 + 14 * Math.sin(from + (Math.PI * i) / 16)]);
    const r = await read(board(...branch(520, 'F-9'), line(...arc(0, 0.4), ...arc(Math.PI, 0)), text(517, 418, 'M'), text(542, 412, 'P-9'), text(542, 423, '25 HP')));
    expect(r.doc.nodes.filter((n) => n.type === 'load')).toHaveLength(1);
    expect(runs(r.doc, 'F-9', 'P-9')).toBe(true);
  });
});

/** an arrow that points up at y, filled by a pen that goes to and fro */
const inked = (x: number, y: number): Op => line(...Array.from({ length: 24 }, (_, i): [number, number] => [x + (i % 2 ? 1 : -1) * (0.05 + (1.9 * i) / 24), y + (8 * i) / 24]));

describe('words that stand apart from what they name', () => {
  it('an arrow from a name to a box gives the box its name and is no wire', async () => {
    const r = await read(board(...branch(520, 'F-9'), rect(495, 400, 50, 26), inked(530, 426.5), line([530, 434], [530, 470]), text(505, 482, 'PANEL LC')));
    const lc = r.doc.nodes.filter((n) => /LC/.test(`${n.tag} ${n.source?.text}`));
    expect(lc).toHaveLength(1);
    expect(lc[0]!.type).toBe('panel');
    expect(lc[0]!.source!.box![1]).toBeLessThan(402);
    expect(runs(r.doc, 'F-9', lc[0]!.id)).toBe(true);
  });
  it('an arrow into a box that has its own name stays a wire', async () => {
    const r = await read(board(...branch(560, 'F-7'), ...panel(560, 400, 'LP-7'), inked(575, 426.5), line([575, 434], [575, 480]), text(545, 492, 'FROM PANEL LC')));
    expect(r.doc.nodes.find((n) => (n.tag ?? n.id) === 'LP-7')?.type).toBe('panel');
    const from = r.doc.nodes.find((n) => /FROM PANEL LC/.test(n.source?.text ?? ''));
    expect(from?.type).toBe('utility');
    expect(runs(r.doc, from!.id, 'LP-7')).toBe(true);
  });
  it('SPARE at a bare end is no load, and the breaker is not reported as a dead end', async () => {
    const r = await read(board(...branch(520, 'F-9'), text(508, 412, 'SPARE')));
    expect(r.doc.nodes.filter((n) => n.type === 'load')).toEqual([]);
    expect(r.issues.filter((i) => i.code === 'dead-end' && i.ids.includes('F-9'))).toEqual([]);
  });
  it('GROUND PER NEC at a bare end is an earth lead and no load', async () => {
    const r = await read(board(...branch(520, 'F-9'), rect(495, 400, 50, 26), text(508, 416, 'LP-9'), line([545, 413], [600, 413], [600, 460]), text(585, 472, 'GROUND PER NEC')));
    expect(r.doc.nodes.filter((n) => /GROUND/.test(n.source?.text ?? '') && n.type === 'load')).toEqual([]);
    expect(runs(r.doc, 'F-9', 'LP-9')).toBe(true);
  });
  it('a wave across the end of a wire does not hide the words of the utility', async () => {
    const half = (x: number, up: number) => Array.from({ length: 9 }, (_, i): [number, number] => [x + i, 66 - up * 3 * Math.sin((Math.PI * i) / 8)]);
    const r = await read([
      line(...half(192, 1), ...half(200, -1).slice(1)),
      text(170, 56, 'TO (E) UTILITY'),
      line([200, 66], [200, 194]),
      ...cb(200, 200, 'M-1', '800A/3P'),
      line([200, 206], [200, 260]),
      heavy(120, 760, 260),
      text(300, 252, 'MSB-1 800A 480V'),
      ...feeder(380, 'LP-2'),
    ]);
    const u = r.doc.nodes.filter((n) => n.type === 'utility');
    expect(u).toHaveLength(1);
    expect(runs(r.doc, u[0]!.id, 'LP-2')).toBe(true);
  });
  it('the line of a floor across a riser diagram joins nothing', async () => {
    const plain = await read(board());
    const r = await read(board(line([60, 360], [900, 360]), text(870, 357, 'LEVEL 1')));
    expect(r.doc.nodes.length).toBe(plain.doc.nodes.length);
    expect(runs(r.doc, 'F-LP-1', 'LP-2')).toBe(false);
  });
});

describe('boxes and contacts drawn in pieces', () => {
  it('a box with round corners is a box', async () => {
    const r3 = 4;
    const round = (x: number, y: number, w: number, h: number): Op => {
      const at = (cx: number, cy: number, a: number) =>
        Array.from({ length: 5 }, (_, i): [number, number] => [cx + r3 * Math.cos(a + (i * Math.PI) / 8), cy + r3 * Math.sin(a + (i * Math.PI) / 8)]);
      const pts = [...at(x + r3, y + r3, Math.PI), ...at(x + w - r3, y + r3, 1.5 * Math.PI), ...at(x + w - r3, y + h - r3, 0), ...at(x + r3, y + h - r3, Math.PI / 2)];
      return line(...pts, pts[0]!);
    };
    const r = await read(board(...branch(520, 'F-9'), round(490, 400, 60, 30), text(506, 418, 'LP-9')));
    expect(r.doc.nodes.filter((n) => n.type === 'panel' && /LP-9/.test(`${n.tag} ${n.source?.text}`))).toHaveLength(1);
    expect(runs(r.doc, 'F-9', 'LP-9')).toBe(true);
  });
  it('a panel drawn as a case with its bus inside is one item', async () => {
    const bar: Op = { k: 'line', w: 4, pts: [[480, 420], [560, 420]] }; // prettier-ignore
    const r = await read(
      board(line([520, 260], [520, 314]), ...cb(520, 320, 'F-9', '100A/3P'), line([520, 326], [520, 420]), rect(470, 400, 100, 50), bar, text(505, 440, 'LP-9')),
    );
    const at = r.doc.nodes.filter((n) => (n.source?.box?.[1] ?? 0) > 390 && (n.source?.box?.[0] ?? 0) > 460);
    expect(at).toHaveLength(1);
    expect(runs(r.doc, 'F-9', at[0]!.id)).toBe(true);
  });
  it('three dots and a blade in pieces, with the name beside them, are the transfer switch', async () => {
    const r = await read(
      board(
        ...branch(520, 'F-9'),
        circle(520, 402, 2, true),
        circle(545, 402, 2, true),
        circle(532, 424, 2, true),
        line([520, 402], [532, 424]),
        line([545, 402], [541, 409]),
        line([536, 417], [532, 424]),
        line([545, 402], [545, 380], [640, 380], [640, 366]),
        circle(640, 350, 16),
        text(637, 353, 'G'),
        text(562, 412, 'ATS-E'),
        text(562, 423, '100A/3P'),
        line([532, 424], [532, 480]),
        ...panel(532, 480, 'EP-1'),
      ),
    );
    const ats = r.doc.nodes.filter((n) => n.type === 'ats');
    expect(ats).toHaveLength(1);
    expect(ats[0]!.tag ?? ats[0]!.id).toBe('ATS-E');
    expect(runs(r.doc, 'ATS-E', 'EP-1')).toBe(true);
    expect(runs(r.doc, 'F-9', 'ATS-E')).toBe(true);
  });
  it('the same number on each feeder is a key to the cable list and no breaker', async () => {
    const keyed = (x: number, n: string): Op[] => [line([x, 260], [x, 314]), ...cb(x, 320, `F-${n}`, '100A/3P'), line([x, 326], [x, 348]), rect(x - 8, 348, 16, 12), text(x - 5, 358, '22', 7), line([x, 360], [x, 400]), ...panel(x, 400, n)]; // prettier-ignore
    const r = await read(board(...keyed(500, 'LP-7'), ...keyed(590, 'LP-8'), ...keyed(680, 'LP-9')));
    expect(r.doc.nodes.filter((n) => n.type === 'breaker').map((n) => n.id)).toHaveLength(6);
    for (const n of ['LP-7', 'LP-8', 'LP-9']) expect(runs(r.doc, `F-${n}`, n)).toBe(true);
  });
});
