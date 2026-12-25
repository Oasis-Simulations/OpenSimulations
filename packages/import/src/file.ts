/**
 * A file in, a one-line out, without a page to draw on: the same code runs in a worker, where a
 * file that never ends can be stopped, and in Node.
 */
import { parseOneLine, type Issue, type OneLine, type OneLineNode } from '@openline3d/core';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { finish } from './build';
import { readCsv } from './csv';
import type { Drawing } from './drawing';
import { findOneLine, type Found } from './find/index';
import { ImportError, LIMITS, plain, type Budget } from './limits';
import { notOneLine, type Look } from './look';
import { listPages, shortlist, takesOver } from './pages';
import { readDxf } from './read/dxf';
import { openPdf, readPage } from './read/pdf';
import { drawingSvg } from './underlay';

export interface ImportResult {
  /** a valid document; every node and edge the reader is unsure of carries a confidence */
  doc: OneLine;
  issues: Issue[];
  /** the page the document came from, to show behind the result while a person checks it */
  underlay?: { url: string; w: number; h: number };
  /**
   * How sure the reader was of an item before it saw that no source reaches it, by id. Once a
   * person draws the missing line, this is what is left to doubt.
   */
  alone?: Record<string, number>;
  /** what the reader did, in plain words */
  notes: string[];
  /** the page that was read, and how many the file has */
  page?: number;
  pages?: number;
  /** other pages that could be a one-line, best first */
  others?: { page: number; title: string }[];
}

/** A page that is a picture: only a model can read it, and only the page of the app can draw it. */
export interface Scan {
  page: number;
  pages: number;
  others: { page: number; title: string }[];
  /** what to tell the person */
  first: string;
  more: string;
}
export type FileKind = 'json' | 'csv' | 'dxf' | 'pdf';
export interface FileRead {
  result?: ImportResult;
  /** the drawing of a DXF as a picture */
  svg?: { text: string; w: number; h: number };
  scan?: Scan;
}

export const CHECK = 'The reader makes mistakes. Compare every item and every connection with the drawing before you use the result.';
// the numbers come from the count by hand in docs/IMPORTERS.md
const FOREIGN =
  'On clean CAD one-lines nearly all symbols came out right in our tests. On drawings the reader had not seen before, about 3 of 4 symbols and 7 of 10 connections were right, some of those pointed the wrong way, and busy sheets got many extra items.';

export async function readFile(kind: FileKind, name: string, data: ArrayBuffer, o: { page?: number; svg: boolean }, budget: Budget): Promise<FileRead> {
  switch (kind) {
    case 'json':
      return { result: fromJson(data) };
    case 'csv': {
      const r = finish(readCsv(text(data), name, budget));
      // the checks that every reader shares speak of a drawing
      const issues = r.issues.map((i) => ({ ...i, text: i.text.replace(/\b([Tt]he) drawing\b/g, '$1 schedule') }));
      return { result: { ...r, issues, notes: [`The schedule was read into ${count(r.doc)}.`, 'Check the types and connections before you use the result.'] } };
    }
    case 'dxf':
      return fromDxf(name, data, o.svg, budget);
    case 'pdf':
      return fromPdf(name, data, o.page, budget);
  }
}

export const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const count = (d: OneLine) => `${many(d.nodes.length, 'item')} and ${many(d.edges.length, 'connection')}`;

function text(data: ArrayBuffer): string {
  const b = new Uint8Array(data);
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b);
  const s = new TextDecoder().decode(b);
  // spreadsheets on Windows still save in the old code page
  return s.includes('�') ? new TextDecoder('windows-1252').decode(b) : s;
}

function fromJson(data: ArrayBuffer): ImportResult {
  let input: unknown;
  try {
    input = JSON.parse(text(data));
  } catch {
    throw new ImportError('broken', 'This file is not valid JSON.');
  }
  // counted before they are checked one by one: a million wrong entries give a million complaints
  for (const [k, v] of Object.entries((input ?? {}) as Record<string, unknown>)) {
    const most = k === 'edges' ? LIMITS.jsonEdges : LIMITS.jsonNodes;
    if (Array.isArray(v) && v.length > most) throw new ImportError('too-large', `This document has ${v.length} entries in "${plain(k, 40)}". The limit is ${most}.`);
  }
  const r = parseOneLine(input);
  if (!r.ok) throw new ImportError('invalid', `This is not a one-line document of this program: ${r.issues[0]?.text ?? 'unknown reason'}`);
  return { doc: r.doc, issues: r.issues, notes: [`The document was read as it is: ${count(r.doc)}.`] };
}

async function fromDxf(name: string, data: ArrayBuffer, svg: boolean, budget: Budget): Promise<FileRead> {
  budget.report(0.1, 'Reading the drawing');
  const { drawing, notes } = await readDxf(data, budget);
  // before the reader takes lines off the page
  const picture = svg ? drawingSvg(drawing) : '';
  budget.report(0.5, 'Finding symbols and connections');
  const f = await findOneLine(drawing, { file: name, name: title(name), budget });
  const three = threeLine(drawing);
  const odd = look(drawing, f);
  const r = finish(f.draft);
  return {
    result: { ...r, issues: [...doubts(odd, r.doc), ...three, ...r.issues], notes: [`Found ${count(r.doc)}.`, ...notes, ...f.notes, FOREIGN, CHECK] },
    ...(svg ? { svg: { text: picture, w: drawing.w, h: drawing.h } } : {}),
  };
}

export const title = (file: string) => file.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ');

/** Three conductors for each circuit are read as three circuits, so the person must know. */
function threeLine(d: Drawing): Issue[] {
  const n = (re: RegExp) => d.texts.filter((t) => re.test(t.s.trim())).length;
  const least = Math.min(n(/^(L1|A[ØΦφ]|[ØΦφ]A|X1|H1)$/i), n(/^(L2|B[ØΦφ]|[ØΦφ]B|X2|H2)$/i), n(/^(L3|C[ØΦφ]|[ØΦφ]C|X3|H3)$/i));
  return least >= 3
    ? [
        {
          severity: 'warning',
          code: 'three-line',
          ids: [],
          text: 'This looks like a three-line diagram, with each phase drawn on its own. The reader is made for one-lines, so expect many wrong items here.',
        },
      ]
    : [];
}

const look = (d: Drawing, f: Found): Look | null =>
  notOneLine({ lines: f.debug.lines, pieces: d.segs.length + d.arcs.length + d.circles.length, nodes: f.draft.nodes, edges: f.draft.edges });
/** The issue that asks, before the check begins, whether this is the right sheet. On a wrong sheet the doubts about its symbols say nothing more. */
const doubts = (l: Look | null, d: OneLine): Issue[] => (l ? [{ severity: 'warning', code: 'no-one-line', ids: [], text: l.text }] : unsure(d));

interface Page {
  n: number;
  found: Found;
  title: string;
  three: Issue[];
  look: Look | null;
  /** connected items that the reader is sure of */
  good: number;
}

/**
 * What a page is worth when several could be the one-line. Past 20 good items a page is one for
 * certain, and then the words on it decide, not its size.
 */
function worth(f: Found): number {
  const used = new Set(f.draft.edges.flatMap((e) => [e.from, e.to]));
  // a line without a name that was taken for a bus says nothing about the page
  const bare = (n: OneLineNode) => n.type === 'bus' && (n.source?.confidence ?? 0) <= 0.6;
  return Math.min(20, f.draft.nodes.filter((n) => used.has(n.id) && (n.source?.confidence ?? 0) >= 0.6 && n.type !== 'load' && !bare(n)).length);
}

/** Said once for the page, because a list of 50 doubts does not say that the page itself is the problem. */
function unsure(d: OneLine): Issue[] {
  const low = d.nodes.filter((n) => (n.source?.confidence ?? 1) < 0.7).length;
  return d.nodes.length >= 6 && low > 0.6 * d.nodes.length
    ? [
        {
          severity: 'warning',
          code: 'mostly-unsure',
          ids: [],
          text: `The reader is unsure of ${low} of ${d.nodes.length} items. The symbols on this drawing are not like the ones it knows, or there are few tags. Drawing it in the editor may be faster.`,
        },
      ]
    : [];
}

async function fromPdf(name: string, data: ArrayBuffer, page: number | undefined, budget: Budget): Promise<FileRead> {
  const file = new PdfFile(data, budget);
  try {
    return await readPdf(name, file, page, budget);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    // pdf.js reports a cancelled file in its own words
    budget.now();
    throw new ImportError('broken', 'This PDF could not be read to the end. The file may be damaged.');
  } finally {
    await file.close();
  }
}

/** A page that asks for too much ends the whole of pdf.js. The other pages are read from a fresh copy. */
class PdfFile {
  private doc: PDFDocumentProxy | null = null;
  constructor(
    private readonly data: ArrayBuffer,
    private readonly budget: Budget,
  ) {}
  async open(): Promise<PDFDocumentProxy> {
    if (!this.doc || this.doc.loadingTask.destroyed) this.doc = await openPdf(this.data, this.budget);
    return this.doc;
  }
  async close(): Promise<void> {
    if (this.doc && !this.doc.loadingTask.destroyed) await this.doc.loadingTask.destroy();
  }
}

async function readPdf(name: string, file: PdfFile, page: number | undefined, budget: Budget): Promise<FileRead> {
  const pages = (await file.open()).numPages;
  if (page !== undefined && (!Number.isInteger(page) || page < 1 || page > pages)) throw new ImportError('no-page', `This file has ${pages} pages. There is no page ${page}.`);
  const list = page === undefined && pages > 1 ? await listPages(await file.open(), budget) : [];
  const tries = page !== undefined ? [page] : pages === 1 ? [1] : shortlist(list, 8).map((p) => p.page);
  const started = performance.now();
  let best: Page | null = null;
  let scan = 0;
  let fault: ImportError | null = null;
  for (const [i, n] of tries.entries()) {
    // a second look at other pages may not use up the time of the first
    if (best && performance.now() - started > LIMITS.time / 4) break;
    // three pages are enough when one of them is clearly a one-line
    if (i >= 3 && best && best.good >= 10) break;
    budget.report(0.4 + (0.5 * i) / tries.length, `Reading page ${n}`);
    try {
      const d = await readPage(await file.open(), n, budget);
      const isPicture = d.imageShare > 0.4;
      if (isPicture && d.segs.length + d.arcs.length < 60) {
        scan ||= n;
        continue;
      }
      const found = await findOneLine(d, { file: name, name: title(name), page: n, budget });
      // after the reading, which adds the words that were drawn as lines
      const three = threeLine(d);
      const good = worth(found);
      // lines over a scan, such as a stamp or a border, are not the drawing
      if (isPicture && good < 3) {
        scan ||= n;
        continue;
      }
      const next = { n, title: list.find((p) => p.page === n)?.title ?? '', found, three, look: look(d, found), good };
      // a plan with many doors is no better than a small one-line further back
      const swap = !!best && !!best.look !== !!next.look ? !!best.look && good > 0 : !best || takesOver(next, best);
      if (swap) best = next;
    } catch (e) {
      if (!(e instanceof ImportError) || e.code === 'aborted' || (e.code === 'time' && !best)) throw e;
      fault = e;
      if (e.code === 'time') break;
    }
  }
  const others = shortlist(list, 8)
    .filter((p) => p.page !== (best?.n ?? scan))
    .map((p) => ({ page: p.page, title: p.title }));
  const more = others.length ? ` Other pages that could be the one-line: ${others.map((p) => p.page).join(', ')}.` : '';

  if (scan && (!best || best.good === 0)) return { scan: { page: scan, pages, others, first: `Page ${scan} is a scan: a picture, without lines that can be followed.`, more } };
  if (!best) throw fault ?? new ImportError('nothing-found', `No one-line symbols were found.${more}`);
  budget.report(0.92, 'Checking the result');
  let r;
  try {
    r = finish(best.found.draft);
  } catch (e) {
    if (e instanceof ImportError && e.code === 'nothing-found')
      throw new ImportError(
        e.code,
        `${best.look && best.look.kind !== 'other' ? `${best.look.text} ` : ''}No one-line symbols were found on page ${best.n}.${more || ' Draw the one-line in the editor instead.'}`,
      );
    throw e;
  }
  const notes = [`Read page ${best.n} of ${pages} and found ${count(r.doc)}.`];
  if (more) notes.push(more.trim());
  if (pages > LIMITS.pages) notes.push(`Only the first ${LIMITS.pages} pages were searched. Name the page if the one-line is further back.`);
  return {
    result: {
      ...r,
      issues: [...doubts(best.look, r.doc), ...best.three, ...r.issues],
      page: best.n,
      pages,
      ...(others.length ? { others } : {}),
      notes: [...notes, ...best.found.notes, FOREIGN, CHECK],
    },
  };
}
