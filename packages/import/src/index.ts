import type { OneLine, SheetLayout } from '@openline3d/core';
import { csvTemplate, writeCsv } from './csv';
import { type FileRead, type ImportResult } from './file';
import { Budget, ImportError, LIMITS, plain } from './limits';
import { readOffPage } from './off-page';
import { listPages, type PageInfo } from './pages';
import { openPdf } from './read/pdf';
import { canDraw, underlay, type Underlay } from './underlay';
import { writeDxf } from './write/dxf';
import { writePdf } from './write/pdf';

export { csvTemplate, ImportError, LIMITS, underlay, type ImportResult, type PageInfo, type Underlay };

export interface ImportOptions {
  page?: number;
  signal?: AbortSignal;
  onProgress?(done: number, text: string): void;
}
export const ACCEPTED = ['.json', '.pdf', '.dxf', '.csv'] as const;

type File = { name: string; data: ArrayBuffer };

export async function importFile(file: File, options: ImportOptions = {}): Promise<ImportResult> {
  const { data } = file;
  const name = plain(file.name, 200) || 'drawing';
  if (data.byteLength > LIMITS.file)
    throw new ImportError(
      'too-large',
      `This file has ${Math.ceil(data.byteLength / 1024 / 1024)} MB. The limit is ${LIMITS.file / 1024 / 1024} MB. Save only the one-line page as its own file.`,
    );
  if (!data.byteLength) throw new ImportError('empty', 'This file is empty.');
  const kind = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  const budget = new Budget(options.signal, options.onProgress);
  budget.now();
  budget.report(0, 'Opening the file');
  switch (kind) {
    case 'json':
    case 'csv':
    case 'dxf':
    case 'pdf': {
      const read = await readOffPage(kind, name, data, options.page, budget);
      return withPage(read, data, budget);
    }
    default:
      throw new ImportError(
        'unknown-type',
        `This kind of file cannot be read. Use one of these: ${ACCEPTED.join(', ')}.${kind === 'dwg' ? ' Save a DWG as DXF in your CAD program first.' : ''}`,
      );
  }
}

/** The page behind the result, which only the page of the app can draw. */
async function withPage({ result, svg }: FileRead, data: ArrayBuffer, budget: Budget): Promise<ImportResult> {
  const r = result;
  if (!canDraw()) return r;
  if (svg) return { ...r, underlay: { url: URL.createObjectURL(new Blob([svg.text], { type: 'image/svg+xml' })), w: svg.w, h: svg.h } };
  if (r.page === undefined) return r;
  try {
    r.underlay = await underlay(data, r.page, 3000, budget);
  } catch (e) {
    if (e instanceof ImportError && e.code === 'aborted') throw e;
    r.notes.push(`The page could not be shown behind the result: ${e instanceof ImportError ? e.message : 'the browser could not draw it.'}`);
  }
  budget.report(1, 'Done');
  return r;
}

/** The pages of a PDF with how well each fits a one-line, for a page picker. */
export async function pdfPages(data: ArrayBuffer, options: Pick<ImportOptions, 'signal' | 'onProgress'> = {}): Promise<PageInfo[]> {
  const budget = new Budget(options.signal, options.onProgress);
  const doc = await openPdf(data, budget);
  try {
    return await listPages(doc, budget);
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** One vector page: the sheet with a border and a title block. */
export function exportPdf(doc: OneLine, layout: SheetLayout): Uint8Array {
  return writePdf(doc, layout);
}
/** R12 ASCII, with a block and attributes for each device. */
export function exportDxf(doc: OneLine, layout: SheetLayout): string {
  return writeDxf(doc, layout);
}
/** An equipment schedule with one row for each item. It reads back into the same one-line. */
export function exportCsv(doc: OneLine): string {
  return writeCsv(doc);
}
