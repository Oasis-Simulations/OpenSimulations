/** What stands on the printed drawings. A plan checker reads the paper, not the file format. */
import { buildModel, parseOneLine, type OneLine } from '@openline3d/core';
import { layoutSheet, paperOf } from '@openline3d/layout';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { fourteenFeeders, onePanel, plant, sample, SAMPLES, sixSets } from '../../layout/tests/sheet-rules';
import { exportDxf, exportPdf } from '../src/index';
import { buildScene, symbolArt } from '../src/write/scene';

interface Word {
  s: string;
  /** left, right and base line, from the lower left corner of the page */
  x0: number;
  x1: number;
  y: number;
}
const docOf = (input: unknown): OneLine => {
  const r = parseOneLine(input);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.doc;
};
const draw = (input: unknown) => {
  const doc = docOf(input);
  return { doc, layout: layoutSheet(buildModel(doc)) };
};

async function pdfWords(input: unknown): Promise<{ words: Word[]; w: number; h: number }> {
  const { doc, layout } = draw(input);
  const task = getDocument({ data: exportPdf(doc, layout), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    const [, , w, h] = page.view as [number, number, number, number];
    const words = (await page.getTextContent()).items.flatMap((i) =>
      'str' in i && i.str.trim() ? [{ s: i.str, x0: i.transform[4] as number, x1: (i.transform[4] as number) + i.width, y: i.transform[5] as number }] : [],
    );
    return { words, w, h };
  } finally {
    await task.destroy();
  }
}

type Entity = { type: string; rows: [number, string][] };
function entities(text: string): Entity[] {
  const lines = text.split('\r\n');
  const out: Entity[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const [code, value] = [Number(lines[i]), lines[i + 1]!];
    if (code === 0) out.push({ type: value, rows: [] });
    else out.at(-1)?.rows.push([code, value]);
  }
  return out;
}
const get = (e: Entity, code: number) => e.rows.find((r) => r[0] === code)?.[1];
const dxf = (input: unknown) => {
  const { doc, layout } = draw(input);
  return entities(exportDxf(doc, layout));
};
/** Words the eye can see: plain text, and attributes that are not hidden. */
const seen = (all: Entity[]) => all.filter((e) => e.type === 'TEXT' || (e.type === 'ATTRIB' && get(e, 70) === '0')).map((e) => get(e, 1)!);
const devices = (all: Entity[]) => {
  const out = new Map<string, { block: string; values: Record<string, string> }>();
  let now: { block: string; values: Record<string, string> } | undefined;
  for (const e of all) {
    if (e.type === 'INSERT') now = { block: get(e, 2)!, values: {} };
    else if (e.type === 'ATTRIB' && now) {
      now.values[get(e, 2)!] = get(e, 1)!;
      if (get(e, 2) === 'TAG') out.set(get(e, 1)!, now);
    }
  }
  return out;
};
/** The printed words in reading order as one string: a note is broken into lines on the sheet. */
const flat = (s: readonly string[]) => s.join(' ').replace(/\s+/g, ' ');

const WIDE = 'WARNING: MAIN SWITCHGEAR MMMM WWWW @@@@ HAS A MECHANICAL KEY INTERLOCK. SEE THE OPERATING MANUAL BEFORE WORK.';
const LONG = 'The feeder names on this sheet are those of the drawing of record; where a name plate differs, the plate counts and the sheet has to be put right.';
const CASES: [string, unknown][] = [
  ...SAMPLES.map((s): [string, unknown] => [s, sample(s)]),
  ['six generators', sixSets()],
  ['fourteen feeders', fourteenFeeders()],
  ['one panel', onePanel()],
  [
    'one panel, six long notes',
    { ...onePanel(), name: 'Panel LP-1 in the plant room of the north building', drawing: { number: 'E-1', notes: [LONG, WIDE, LONG, WIDE, 'Short.', LONG] } },
  ],
  ['fourteen feeders, six long notes', { ...fourteenFeeders(), drawing: { notes: [WIDE, LONG, WIDE, LONG, WIDE, 'Short.'] } }],
  ['plant 17', plant(17)],
];

describe.each(CASES)('%s on paper', (_, input) => {
  const { doc } = draw(input);
  const notes = doc.drawing?.notes ?? [];

  it('prints every note, in PDF and in DXF', async () => {
    const pdf = flat((await pdfWords(input)).words.map((w) => w.s));
    const cad = flat(seen(dxf(input)));
    for (const n of notes) {
      expect(pdf).toContain(n);
      expect(cad).toContain(n);
    }
    expect(pdf.includes('NOTES')).toBe(notes.length > 0);
  });

  it('keeps every word inside the border, and no two words on each other', async () => {
    const { words, w } = await pdfWords(input);
    const out = words.filter((a) => a.x0 < 28 || a.x1 > w - 28);
    expect(out).toEqual([]);
    const hit = words.flatMap((a, i) => words.slice(i + 1).flatMap((b) => (Math.abs(a.y - b.y) < 2 && a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 ? [`${a.s} on ${b.s}`] : [])));
    expect(hit).toEqual([]);
  });

  it('draws the normal position: open devices open and marked N.O., all others closed', () => {
    const { layout } = draw(input);
    const cad = devices(dxf(input));
    for (const n of buildScene(doc, layout).nodes) {
      const it = doc.nodes.find((x) => x.id === n.id)!;
      expect(n.open, n.id).toBe(it.normal === 'open');
      const words = n.words.flatMap((w) => (w.t === 'text' ? [w.s] : []));
      expect(
        words.some((s) => s.includes('N.O.')),
        n.id,
      ).toBe(it.normal === 'open');
      expect(cad.get(it.tag ?? it.id)?.block.endsWith('_OPEN'), n.id).toBe(it.normal === 'open');
    }
  });

  it('explains in the legend each symbol that it uses, and no other', () => {
    const { layout } = draw(input);
    const scene = buildScene(doc, layout);
    const shown = paperOf(scene.model, layout, { live: false }).ink.flatMap((i) => (i.t === 'glyph' ? [`${i.glyph}${i.open ? ' open' : ''}`] : []));
    const used = scene.nodes.map((n) => `${n.glyph}${n.open ? ' open' : ''}`);
    expect(used.filter((u) => !shown.includes(u))).toEqual([]);
    expect(shown.filter((s) => !used.some((u) => u.split(' ')[0] === s.split(' ')[0]))).toEqual([]);
  });
});

describe('symbols', () => {
  it.each(['breaker', 'drawout-breaker', 'mv-breaker', 'starter', 'switch', 'fuse'] as const)('%s looks different when it is open', (g) => {
    const size = { hw: 10, hh: 20 };
    expect(symbolArt(g, { ...size, open: true })).not.toEqual(symbolArt(g, { ...size, open: false }));
  });
});

describe('what the samples print', () => {
  it('prints a starter in a motor control center as a starter', () => {
    const cad = devices(dxf(sample('industrial-mv')));
    for (const t of ['MC11', 'MC12', 'MC13', 'MC21', 'MC22', 'MC23']) expect(cad.get(t), t).toMatchObject({ block: 'OL3D_STARTER', values: { STARTER: 'YES' } });
    expect(cad.get('LF11')?.block).toBe('OL3D_DRAWOUT_BREAKER');
  });

  it('draws the closed disconnect closed', () => {
    expect(devices(dxf(sample('server-room'))).get('DS-1')?.block).toBe('OL3D_SWITCH');
  });

  it('prints both voltages of a PDU and the system of a bus', async () => {
    const pdf = (await pdfWords(sample('data-hall-2n'))).words.map((w) => w.s);
    expect(pdf.filter((s) => s === '480 V - 415 V')).toHaveLength(4);
    expect(pdf).toContain('480Y/277 V, 3PH, 4W');
    expect(seen(dxf(sample('data-hall-2n'))).filter((s) => s === '480 V - 415 V')).toHaveLength(4);
  });

  it('never invents phases and wires that the document does not give', async () => {
    const bare = sample('industrial-mv');
    for (const n of bare.nodes) if (n.rating) for (const k of ['phases', 'wires'] as const) delete n.rating[k];
    const pdf = (await pdfWords(bare)).words.map((w) => w.s).join('\n');
    expect(pdf).not.toMatch(/\dPH|\dW\b/);
    expect(pdf).not.toContain('Y/277');
  });

  it('prints the tag of a lineup that differs from the tag of its bus', async () => {
    const pdf = (await pdfWords(sample('data-hall-2n'))).words.map((w) => w.s);
    expect(pdf.some((s) => /^MBC-A\s+BYPASS CABINET$/.test(s))).toBe(true);
    expect(pdf).toContain('UDB-A');
  });
});
