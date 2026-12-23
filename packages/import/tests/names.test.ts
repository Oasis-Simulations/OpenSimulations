/** What on a page is the name of an item, and what only stands beside it: sizes, notes and cables. */
import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { asTag, isFuseLink, isNote, saysStarter } from '../src/grammar';
import { importFile } from '../src/index';
import { circle, line, rect, service, text, toPdf, type Op } from './draw';

type P = [number, number];
const read = async (ops: readonly Op[]): Promise<OneLine> => (await importFile({ name: 'drawing.pdf', data: toPdf(ops) })).doc;
const tags = (d: OneLine) => d.nodes.map((n) => n.tag ?? n.id);
const arc = (x: number, y: number, r: number, from: number, to: number): Op =>
  line(
    ...Array.from(
      { length: 13 },
      (_, k): P => [x + r * Math.cos(((from + ((to - from) * k) / 12) * Math.PI) / 180), y + r * Math.sin(((from + ((to - from) * k) / 12) * Math.PI) / 180)],
    ),
  );

/** Breaker, contactor plates, the two hooks of an overload relay and a motor, in one line below the bus. */
const starter = (words: Op[], motor: Op[]): Op[] => [
  ...service(),
  line([560, 240], [560, 280]),
  rect(554, 280, 12, 12),
  line([560, 292], [560, 312]),
  line([552, 312], [568, 312]),
  line([552, 319], [568, 319]),
  line([560, 319], [560, 333]),
  arc(560, 338, 5, -90, 90),
  arc(560, 348, 5, 90, 270),
  line([560, 353], [560, 420]),
  circle(560, 434, 14),
  ...words,
  ...motor,
];

describe('a starter', () => {
  it('is one item, and the motor under it keeps its own tag and its power', async () => {
    const d = await read(
      starter([text(574, 284, '30A'), text(574, 295, 'MCP'), text(574, 318, 'SIZE 1')], [text(556, 438, 'M'), text(544, 460, 'P-L01'), text(544, 471, '5.6 kW')]),
    );
    expect(tags(d).filter((t) => /SIZE|MCP/.test(t))).toEqual([]);
    const motor = d.nodes.find((n) => (n.tag ?? n.id) === 'P-L01');
    expect(motor).toMatchObject({ type: 'load', load: 'motor', rating: { kw: 5.6 } });
    const above = d.edges.filter((e) => e.to === motor!.id).map((e) => d.nodes.find((n) => n.id === e.from)!);
    expect(above.map((n) => [n.type, n.params?.starter])).toEqual([['breaker', true]]);
  });

  it('gives a power that stands beside it to the motor behind it', async () => {
    const d = await read(starter([text(574, 284, '30A/3P'), text(574, 295, '7.5 HP'), text(574, 318, 'SIZE 1')], [text(556, 438, 'M'), text(544, 460, 'P-L02')]));
    expect(d.nodes.find((n) => (n.tag ?? n.id) === 'P-L02')).toMatchObject({ params: { hp: 7.5 }, rating: { kw: 5.6 } });
  });
});

describe('sizes, ratings and notes', () => {
  it.each(['00', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'])('SIZE %s is the size of a starter', (n) => {
    expect(asTag(`SIZE ${n}`).sure).toBe(0);
    expect(asTag(`NEMA SIZE ${n}`).sure).toBe(0);
    expect(saysStarter(`SIZE ${n}`)).toBe(true);
  });
  it.each(['5.6 kW', '7.5 HP', '(2) 400AF', '2-200A', '2P-25A', '480-208/120', '42-POLE', '75 KVAR', 'TO', 'FROM'])('%s is no tag', (s) => expect(asTag(s).sure).toBeLessThan(0.3));
  it.each(['K40', '65E', '20T', 'CLASS RK5', 'RK-1'])('%s is the link in a fuse', (s) => expect(isFuseLink(s)).toBe(true));
  it.each(['FU-1', 'F1', 'K-40A'])('%s is not', (s) => expect(isFuseLink(s)).toBe(false));
  it('takes the name in front of or behind its ratings', () => {
    expect(asTag('(MDP-1) 480V').tag).toBe('MDP-1');
    expect(asTag('A.T.S. 150A').tag).toBe('ATS');
    expect(asTag('ATS-2 150A').tag).toBe('ATS-2');
  });
  it('knows a note from a name', () => {
    expect(isNote('NOTE 4')).toBe(true);
    expect(isNote('P-L01')).toBe(false);
  });
});

describe('the name of a cable', () => {
  const pump = (...words: Op[]) => [...service(), line([500, 240], [500, 294]), rect(494, 294, 12, 12), text(512, 298, 'CB-9'), text(512, 309, '100A/3P'), line([500, 306], [500, 420]), circle(500, 434, 14), text(496, 438, 'M'), ...words]; // prettier-ignore
  it('is not the name of what it feeds', async () => {
    const d = await read(pump(text(520, 416, 'C-P-9'), text(520, 427, '4C 120mm2 Cu XLPE'), text(520, 449, 'P-9')));
    expect(tags(d)).toContain('P-9');
    expect(tags(d)).not.toContain('C-P-9');
  });
  it('stays a tag where neither the item nor a cable is on the page', async () => {
    const d = await read(pump(text(520, 432, 'C-P-9'), text(520, 443, '50 HP')));
    expect(tags(d)).toContain('C-P-9');
  });
});

describe('a circle of a motor', () => {
  it.each(['M', 'M 3~', 'M3~'])('%s', async (s) => {
    const ops = service().map((o) => (o.k === 'text' && o.s === 'M' ? text(388, 438, s, 6) : o));
    const d = await read(ops);
    expect(d.nodes.find((n) => (n.tag ?? n.id) === 'P-1')).toMatchObject({ type: 'load', load: 'motor' });
  });
});

it('a junction box in a wire does not end the wire', async () => {
  const d = await read(service().flatMap((o) => (o.k === 'line' && o.pts[0]![0] === 400 && o.pts[0]![1] === 306 ? [line([400, 306], [400, 350]), rect(392, 350, 16, 16), text(395, 361, 'JB', 7), line([400, 366], [400, 420])] : [o]))); // prettier-ignore
  const motor = d.nodes.find((n) => (n.tag ?? n.id) === 'P-1')!;
  expect(d.edges.filter((e) => e.to === motor.id).map((e) => e.from)).toEqual(['CB-2']);
  expect(tags(d)).not.toContain('JB');
});

it('a wavy cable is a connection', async () => {
  const wave = line(...Array.from({ length: 41 }, (_, k): P => [400 + 4 * Math.sin((k * Math.PI) / 5), 306 + (114 * k) / 40]));
  const d = await read(service().map((o) => (o.k === 'line' && o.pts[0]![0] === 400 && o.pts[0]![1] === 306 ? wave : o)));
  expect(d.edges.some((e) => e.from === 'CB-2' && e.to === 'P-1')).toBe(true);
});
