import type { OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { importFile, pdfPages } from '../src/index';
import { rate, shortlist } from '../src/pages';
import { Budget, LIMITS } from '../src/limits';
import { cadText } from '../src/read/cad-text';
import { readDxf } from '../src/read/dxf';
import { drawingSvg } from '../src/underlay';
import { circle, dxf, line, links, pdfOps, rawPdf, rect, service, text, toDxf, toPdf } from './draw';
import { busy, SLOW } from '../../../tools/testing/pace';

const pdf = (data: ArrayBuffer, options = {}) => importFile({ name: 'drawing.pdf', data }, options);
const cad = (data: ArrayBuffer) => importFile({ name: 'drawing.dxf', data });
const kinds = (d: OneLine) => Object.fromEntries(d.nodes.map((n) => [n.id, n.type]));

describe('bare lines and letters', () => {
  it.each([
    ['PDF', async () => (await pdf(toPdf(service()))).doc],
    ['DXF', async () => (await cad(toDxf(service()))).doc],
  ])('are read as a one-line from %s', async (_, run) => {
    const doc = await run();
    expect(kinds(doc)).toMatchObject({ 'T-1': 'transformer', 'CB-M': 'breaker', 'CB-1': 'breaker', 'CB-2': 'breaker', 'P-1': 'load', 'GEN-1': 'generator', 'ATS-1': 'ats' });
    const bus = doc.nodes.find((n) => n.type === 'bus')!;
    expect(bus.rating).toMatchObject({ a: 2000, v: 480 });
    expect(links(doc)).toEqual(expect.arrayContaining(['T-1>CB-M', `CB-M>${bus.id}`, `${bus.id}>CB-1`, `${bus.id}>CB-2`, 'CB-1>ATS-1', 'CB-2>P-1', 'GEN-1>ATS-1', 'ATS-1>EP-1']));
    // the lines that cross do not touch
    expect(links(doc)).not.toContain('GEN-1>P-1');
    expect(doc.nodes.find((n) => n.id === 'T-1')?.rating).toMatchObject({ kva: 1500, v: 13800, vSecondary: 480 });
    expect(doc.nodes.find((n) => n.id === 'P-1')?.load).toBe('motor');
  });

  it('keeps places on the page, with y down', async () => {
    const { doc } = await pdf(toPdf(service()));
    const cb = doc.nodes.find((n) => n.id === 'CB-M')!;
    expect(cb.pos!.x).toBeCloseTo(400, 0);
    expect(cb.pos!.y).toBeCloseTo(180, 0);
    expect(cb.source).toMatchObject({ page: 1, text: expect.stringContaining('2000A/3P') as string });
  });
});

describe('habits of real drawings', () => {
  const plainRead = async () => links((await pdf(toPdf(service()))).doc);

  it('looks past a stamp across the sheet', async () => {
    const more = [line([500, 240], [500, 330]), text(490, 356, 'FEEDER F-3')];
    const head = '495 370 m 505 370 l 500 360 l f';
    const stamp = 'BT /F 90 Tf 0.7 0.7 -0.7 0.7 220 40 Tm (NOT FOR CONSTRUCTION) Tj ET';
    const { doc } = await pdf(rawPdf([`${pdfOps([...service(), ...more])}\n${head}\n${stamp}`]));
    expect(doc.nodes.some((n) => /CONSTRUCTION/.test(`${n.tag} ${n.name} ${n.source?.text}`))).toBe(false);
    // the box of the stamp lies over the arrowhead, which must stay
    const feeder = doc.nodes.find((n) => /F-3/.test(`${n.tag ?? n.id} ${n.source?.text}`));
    expect(feeder?.type).toBe('load');
    expect(doc.edges.some((e) => e.to === feeder?.id)).toBe(true);
  });

  it('does not take a chain line around gear for wires, or its dots for joints', async () => {
    // the dots fall on the wires at x = 260 and x = 400
    const dashes = Array.from({ length: 8 }, (_, i) => line([137 + 70 * i, 340], [173 + 70 * i, 340]));
    const dots = Array.from({ length: 7 }, (_, i) => circle(190 + 70 * i, 340, 0.6, true));
    expect(links((await pdf(toPdf([...service(), ...dashes, ...dots]))).doc)).toEqual(await plainRead());
  });

  it('reads symbols that were plotted twice once', async () => {
    expect(links((await pdf(toPdf([...service(), ...service()]))).doc)).toEqual(await plainRead());
  });

  it('keeps the words of a block for the person who checks it', async () => {
    const block = dxf([0, 'BLOCK'], [2, 'BREAKER'], [10, 0], [20, 0]) + dxf([0, 'LINE'], [10, -5], [20, -5], [11, 5], [21, 5]) + dxf([0, 'ENDBLK']);
    const put = dxf([0, 'INSERT'], [66, 1], [2, 'BREAKER'], [10, 500], [20, 400], [0, 'ATTRIB'], [10, 510], [20, 400], [40, 8], [2, 'TAG'], [1, 'CB-9'], [70, 0], [0, 'SEQEND']);
    const { doc } = await cad(toDxf([...service(), line([500, 240], [500, 295]), line([500, 305], [500, 380]), rect(480, 380, 40, 20), text(486, 393, 'LP-9')], block, put));
    expect(doc.nodes.find((n) => n.id === 'CB-9')?.source?.text).toMatch(/CB-9/);
    // and shows the symbol and its attributes in the picture behind the result
    const { drawing } = await readDxf(toDxf([line([500, 240], [500, 295])], block, put), new Budget());
    expect(drawing.placed).toHaveLength(1);
    const svg = drawingSvg(drawing);
    expect(svg).toContain('CB-9');
    expect(svg.match(/M[\d. ]+L/g)).toHaveLength(2);
  });
});

describe('pages', () => {
  it('finds the one-line in a set and names the others', async () => {
    const notes = Array.from({ length: 12 }, (_, i) => text(60, 60 + 20 * i, `Contractor shall verify all conditions in the field before work is started, item ${i + 1}.`));
    const set = rawPdf([
      pdfOps([text(60, 30, 'SHEET INDEX'), text(60, 45, 'E-101 ONE-LINE DIAGRAM'), ...notes]),
      pdfOps(notes),
      pdfOps([...service(), text(700, 660, 'ONE-LINE DIAGRAM', 14)]),
    ]);
    const r = await pdf(set);
    expect(r).toMatchObject({ page: 3, pages: 3 });
    expect((await pdf(set, { page: 3 })).doc.nodes).toHaveLength(r.doc.nodes.length);
    await expect(pdf(set, { page: 9 })).rejects.toMatchObject({ code: 'no-page' });
  });

  it('ranks a list of sheets under a drawing', () => {
    const page = (list: string[]) => rate(list.map((s) => ({ s, h: 8 })));
    const drawing = page(['ONE-LINE DIAGRAM', '1500 KVA', '2000A/3P', '400A/3P', '480Y/277V', 'ATS-1']);
    const index = page(['DRAWING INDEX', 'E-101 ONE-LINE DIAGRAM', 'E-102 POWER PLAN', 'E-103 LIGHTING PLAN', 'E-104 DETAILS']);
    expect(drawing.score).toBeGreaterThan(index.score);
    expect(
      shortlist([
        { page: 1, ...index },
        { page: 2, ...drawing },
      ])[0]!.page,
    ).toBe(2);
  });
});

describe('DXF', () => {
  it('uses the attributes of blocks, whatever the block looks like', async () => {
    const block = (name: string) =>
      dxf([0, 'BLOCK'], [8, '0'], [2, name], [70, 2], [10, 0], [20, 0], [0, 'LINE'], [8, '0'], [10, -8], [20, -8], [11, 8], [21, 8], [0, 'ENDBLK'], [8, '0']);
    const insert = (name: string, y: number, attrs: [string, string][]) =>
      dxf([0, 'INSERT'], [8, 'E-EQPM'], [66, 1], [2, name], [10, 400], [20, y]) +
      attrs.map(([k, v], i) => dxf([0, 'ATTRIB'], [8, 'E-EQPM'], [10, 420], [20, y - 10 * i], [40, 7], [1, v], [2, k], [70, 0])).join('') +
      dxf([0, 'SEQEND'], [8, 'E-EQPM']);
    const { doc } = await cad(
      toDxf(
        [line([400, 108], [400, 192]), line([400, 208], [400, 292]), text(50, 50, 'ONE LINE'), text(50, 70, 'NOTES'), text(50, 90, 'SHEET E1')],
        block('UTILITY') + block('XFMR') + block('CKT_BKR'),
        insert('UTILITY', 600, [['TAG', 'UTIL-A']]) +
          insert('XFMR', 500, [
            ['TAG', 'TX-9'],
            ['KVA', '750'],
          ]) +
          insert('CKT_BKR', 400, [
            ['TAG', '52-M'],
            ['TRIP', '1200A'],
          ]),
      ),
    );
    expect(kinds(doc)).toEqual({ 'UTIL-A': 'utility', 'TX-9': 'transformer', '52-M': 'breaker' });
    expect(links(doc)).toEqual(['TX-9>52-M', 'UTIL-A>TX-9']);
    expect(doc.nodes.find((n) => n.id === 'TX-9')?.rating).toMatchObject({ kva: 750 });
  });

  it('takes the formatting out of CAD text', () => {
    expect(cadText('{\\fArial|b0;\\H2.5;MSB-A}\\P%%u2000A%%u', true)).toEqual(['MSB-A', '2000A']);
    expect(cadText('3%%c 480V')).toEqual(['3Ø 480V']);
  });

  it('reads a binary file the same as an ASCII one', async () => {
    const ascii = new TextDecoder().decode(toDxf(service())).split('\n');
    const out: number[] = [...new TextEncoder().encode('AutoCAD Binary DXF\r\n\x1a\0')];
    for (let i = 0; i + 1 < ascii.length; i += 2) {
      const code = Number(ascii[i]);
      const v = ascii[i + 1]!;
      out.push(code & 255, code >> 8);
      const b = new DataView(new ArrayBuffer(8));
      if (code >= 10 && code < 60) {
        b.setFloat64(0, Number(v), true);
        out.push(...new Uint8Array(b.buffer));
      } else if ((code >= 60 && code < 80) || (code >= 370 && code < 380)) {
        b.setInt16(0, Number(v), true);
        out.push(...new Uint8Array(b.buffer, 0, 2));
      } else if (code >= 90 && code < 100) {
        b.setInt32(0, Number(v), true);
        out.push(...new Uint8Array(b.buffer, 0, 4));
      } else out.push(...new TextEncoder().encode(v), 0);
    }
    const [a, b] = [await cad(toDxf(service())), await cad(new Uint8Array(out).buffer)];
    expect(links(b.doc)).toEqual(links(a.doc));
  });
});

it('a closed path leaves no dot where it began', async () => {
  // a small mark on the crossing of the generator line and the pump line, with its last side drawn or closed
  const mark = async (end: string) => links((await pdf(rawPdf([`${pdfOps(service())}\n1 w 400 320 m 401 321 l 402 320 l ${end} S`]))).doc);
  const drawn = await mark('400 320 l');
  expect(drawn).toEqual(links((await pdf(toPdf(service()))).doc));
  expect(await mark('h')).toEqual(drawn);
});

it('a line without length and with a round pen is still a dot', async () => {
  const joins = links((await pdf(rawPdf([`${pdfOps(service())}\n1 J 5 w [] 0 d 400 320 m 400 320 l S`]))).doc);
  expect(joins).not.toEqual(links((await pdf(toPdf(service()))).doc));
});

it('the list of pages has every page of a long set', async () => {
  const pages = await pdfPages(rawPdf([...Array.from({ length: LIMITS.pages }, () => ''), pdfOps(service())]));
  expect(pages).toHaveLength(LIMITS.pages + 1);
  expect(pages.at(-1)).toMatchObject({ page: LIMITS.pages + 1, silent: false });
});

describe('files that mean harm, or are broken', () => {
  it('says what is wrong in plain words', async () => {
    const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
    await expect(pdf(bytes('not a pdf'))).rejects.toMatchObject({ name: 'ImportError', code: 'broken' });
    await expect(pdf(toPdf(service()).slice(0, 300))).rejects.toMatchObject({ name: 'ImportError' });
    await expect(cad(bytes('AC1032 binary stuff'))).rejects.toMatchObject({ code: 'dwg' });
    await expect(cad(bytes('hello'))).rejects.toMatchObject({ code: 'broken' });
    await expect(importFile({ name: 'a.json', data: bytes('{') })).rejects.toMatchObject({ code: 'broken' });
    await expect(importFile({ name: 'a.json', data: bytes('{"nodes": []}') })).rejects.toMatchObject({ code: 'invalid' });
    await expect(importFile({ name: 'a.exe', data: bytes('MZ') })).rejects.toMatchObject({ code: 'unknown-type' });
    await expect(importFile({ name: 'a.pdf', data: new ArrayBuffer(0) })).rejects.toMatchObject({ code: 'empty' });
    await expect(pdf(rawPdf(['']))).rejects.toMatchObject({ code: 'nothing-found' });
  });

  it('does not grow without end on blocks that hold blocks', async () => {
    let blocks = '';
    for (let i = 0; i < 12; i++)
      blocks += dxf(
        [0, 'BLOCK'],
        [2, `B${i}`],
        [10, 0],
        [20, 0],
        ...Array.from({ length: 10 }, (): [number, string | number][] => [
          [0, 'INSERT'],
          [2, `B${i + 1}`],
          [10, 1],
          [20, 1],
        ]).flat(),
        [0, 'ENDBLK'],
        [8, '0'],
      );
    blocks += dxf([0, 'BLOCK'], [2, 'B12'], [10, 0], [20, 0], [0, 'INSERT'], [2, 'B0'], [10, 0], [20, 0], [0, 'ENDBLK'], [8, '0']);
    const t = busy();
    await expect(cad(toDxf(service(), blocks, dxf([0, 'INSERT'], [2, 'B0'], [10, 0], [20, 0])))).rejects.toMatchObject({ code: 'too-large' });
    expect(busy() - t).toBeLessThan(10_000 * SLOW);
  });

  it('stops when the person cancels, before and during the work', async () => {
    await expect(pdf(toPdf(service()), { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: 'aborted' });
    const stop = new AbortController();
    const run = pdf(rawPdf(Array.from({ length: 60 }, () => pdfOps(service()))), { signal: stop.signal, onProgress: (n: number) => n > 0.05 && stop.abort() });
    await expect(run).rejects.toMatchObject({ code: 'aborted' });
  });

  it('keeps markup and hidden characters in a drawing from becoming more than text', async () => {
    const bad = service().map((o) => (o.k === 'text' && o.s === '500 KW' ? { ...o, s: '500 KW <img src=x onerror=alert(1)>' } : o));
    const r = await pdf(toPdf([...bad, rect(700, 500, 60, 30), text(706, 518, '<b>LP-9</b>')]));
    expect(JSON.stringify([r.doc, r.issues, r.notes])).not.toMatch(/[<]/);
  });

  it('fetches nothing', async () => {
    const real = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = () => {
      calls++;
      return Promise.reject(new Error('no network'));
    };
    try {
      await pdf(rawPdf([pdfOps(service())], '/AA << /O << /S /URI /URI (http://127.0.0.1:9/x) >> >>'));
      await cad(
        toDxf(
          service(),
          dxf([0, 'BLOCK'], [2, 'XREF'], [70, 4], [10, 0], [20, 0], [1, 'http://127.0.0.1:9/x.dwg'], [0, 'ENDBLK']),
          dxf([0, 'INSERT'], [2, 'XREF'], [10, 0], [20, 0]),
        ),
      );
    } finally {
      globalThis.fetch = real;
    }
    expect(calls).toBe(0);
  });
});
