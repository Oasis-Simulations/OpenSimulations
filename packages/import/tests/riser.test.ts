/** A riser diagram: boxes on floors, conduits with round corners, no source on the page. And what is no equipment at all. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { importFile } from '../src/index';
import { takesOver } from '../src/pages';
import { circle, line, pdfOps, rawPdf, rect, service, text, type Op } from './draw';

const read = (ops: Op[], more = '') => importFile({ name: 'a.pdf', data: rawPdf([`${pdfOps(ops)}\n${more}`]) });
const links = (d: OneLine) => d.edges.map((e) => `${e.from}>${e.to}`).sort();
const box = (x: number, y: number, w: number, h: number, ...words: string[]): Op[] => [rect(x, y, w, h), ...words.map((s, i) => text(x + 8, y + 14 + 11 * i, s))];
const floor = (y: number, name: string): Op[] => [
  { k: 'line', w: 1.6, pts: [[60, y], [940, y]] }, // prettier-ignore
  text(870, y - 3, name),
  // the walls of the rooms stand on the floor
  line([70, y], [70, y - 116], [500, y - 116], [500, y]),
];
/** from the side of the board up beside a panel, with a round corner of radius r */
const conduit = (x0: number, y0: number, x1: number, y1: number, r = 6): string => {
  const [a, b, c, d] = [700 - y0, 700 - y1, 0.5523 * r, x1 - r];
  return `0.8 w [] 0 d ${x0} ${a} m ${d} ${a} l S ${d} ${a} m ${d + c} ${a} ${x1} ${a + r - c} ${x1} ${a + r} c S ${x1} ${a + r} m ${x1} ${b} l S`;
};
const riser: Op[] = [
  ...floor(130, 'THIRD FLOOR'),
  ...floor(300, 'SECOND FLOOR'),
  ...floor(620, 'FINISHED GRADE'),
  ...box(100, 520, 110, 100, 'SWITCHBOARD', 'MSA', '2000A', '480Y/277V', '%%u3%%C, 4W'),
  ...box(320, 520, 110, 100, 'SWITCHBOARD', 'WR1', '800A MLO', '480Y/277V', '3%%C, 4W'),
  line([210, 560], [320, 560]),
  ...box(700, 60, 70, 70, 'PANEL', 'LP3', '480Y/277V', '3%%C, 4W'),
  ...box(560, 230, 70, 70, 'PANEL', 'LP2', '480Y/277V', '3%%C, 4W'),
  line([785, 95], [770, 95]),
  line([645, 265], [630, 265]),
];
const wires = [conduit(430, 545, 785, 95), conduit(430, 575, 645, 265)].join('\n');

describe('a riser diagram', () => {
  it('follows a conduit around a round corner, on every feeder', async () => {
    const r = await read(riser, wires);
    expect(links(r.doc)).toEqual(['MSA>WR1', 'WR1>LP2', 'WR1>LP3']);
  });

  it('starts at the main switchboard when no source is drawn, and leaves the direction a question', async () => {
    const r = await read(riser, wires);
    for (const e of r.doc.edges) expect(e.confidence).toBeLessThan(0.8);
    const first = r.issues.find((i) => i.code === 'no-source-found');
    expect(first?.ids[0]).toBe('MSA');
    expect(first?.ids).toHaveLength(4);
  });

  it('takes no floor for a bus, however heavy its line is', async () => {
    const r = await read(riser, wires);
    expect(r.doc.nodes.filter((n) => n.type === 'bus')).toEqual([]);
    expect(r.doc.nodes).toHaveLength(4);
  });

  it('reads the CAD codes and never makes a tag of phases and wires', async () => {
    const r = await read(riser, wires);
    expect(r.doc.nodes.map((n) => n.tag ?? n.id).sort()).toEqual(['LP2', 'LP3', 'MSA', 'WR1']);
    expect(JSON.stringify(r.doc)).not.toContain('%%');
    expect(r.doc.nodes.find((n) => n.id === 'LP3')?.rating).toMatchObject({ phases: 3, wires: 4 });
  });
});

describe('an item that no source reaches', () => {
  const lost: Op[] = [...box(800, 420, 70, 40, 'PANEL LP9', '225A'), line([835, 460], [835, 520]), ...box(800, 520, 70, 40, 'PANEL LP10', '100A')];

  it('is named first, with everything behind it, and is not sure', async () => {
    const r = await read([...service(), ...lost]);
    const at = r.issues.findIndex((i) => i.code === 'no-source-found');
    const own = r.issues[at]!;
    expect(own.ids).toHaveLength(2);
    expect(own.text).toMatch(/^The reader found no connection to a source for /);
    expect(r.issues.slice(0, at).every((i) => !i.ids.length)).toBe(true);
    for (const id of own.ids) expect(r.doc.nodes.find((n) => n.id === id)?.source?.confidence).toBeLessThan(0.5);
  });

  it('is not said where every line was found', async () => {
    expect((await read(service())).issues.filter((i) => i.code === 'no-source-found')).toEqual([]);
  });
});

describe('what is no equipment', () => {
  /** one breaker between a service and a panel */
  const small: Op[] = [
    text(420, 46, 'UTILITY'), text(420, 57, '13.8 kV, 3 PH'), line([400, 60], [400, 174]), rect(394, 174, 12, 12), text(412, 180, 'CB-1'), text(412, 191, '400A/3P'),
    line([400, 186], [400, 260]), ...box(365, 260, 70, 40, 'PANEL LP1', '400A'),
  ]; // prettier-ignore

  /** a strip of six terminals: boxes on top of each other, with a dot at each corner */
  const strips = (x: number, y: number): Op[] => [
    ...Array.from({ length: 6 }, (_, i): Op[] => [rect(x, y + 11 * i, 28, 11), circle(x, y + 11 * i, 0.5, true), text(x - 16, y + 9 + 11 * i, String(28 + i))]).flat(),
    circle(x, y + 66, 0.5, true),
    text(x - 30, y - 6, 'PREFERRED SELECT'),
  ];

  it('strips of terminals make no buses beside a one-line', async () => {
    const plain = await read(service());
    const r = await read([...service(), ...strips(850, 100), ...strips(850, 400)]);
    expect(links(r.doc)).toEqual(links(plain.doc));
    expect(r.doc.nodes).toHaveLength(plain.doc.nodes.length);
  });

  it('a page with nothing else holds no one-line', async () => {
    await expect(read([...strips(200, 100), ...strips(400, 100), ...strips(600, 100), text(60, 40, 'TERMINALS')])).rejects.toMatchObject({ code: 'nothing-found' });
  });

  it('the page with the drawing opens, not the page with more lines', async () => {
    const title = [text(700, 640, 'ONE LINE DIAGRAM', 12), text(700, 660, 'SHEET')];
    const many = [100, 200, 300, 400, 500, 600, 700, 800].flatMap((x) => strips(x, 200));
    const r = await importFile({ name: 'a.pdf', data: rawPdf([pdfOps([...small, ...title]), pdfOps([...many, ...title])]) });
    expect(r.page).toBe(1);
  });

  it('a page loses its place only to one that holds a lot more', () => {
    const page = (title: string, good: number) => ({ title, good });
    expect(takesOver(page('ONE-LINE', 8), page('ONE-LINE', 4))).toBe(false);
    expect(takesOver(page('OVERALL ONE-LINE', 20), page('PARTIAL ONE-LINE', 8))).toBe(true);
    expect(takesOver(page('', 12), page('ONE-LINE', 5))).toBe(false);
    expect(takesOver(page('', 3), page('ONE-LINE', 0))).toBe(true);
  });

  it('signs on a monitor are no utilities', async () => {
    const sign = (y: number, ...words: string[]): Op[] => [
      line([800, y], [812, y]),
      line([812, y], [820, y - 4], [820, y + 4], [812, y]),
      ...words.map((w) => text(824, y + 3, w)),
    ];
    const r = await read([...small, rect(740, 80, 60, 120), text(746, 100, 'SYSTEM'), text(746, 111, 'MONITOR'), ...sign(130), ...sign(160, 'DERIVED METERS')]);
    expect(r.doc.nodes.map((n) => n.type).sort()).toEqual(['breaker', 'panel', 'utility']);
  });
});
