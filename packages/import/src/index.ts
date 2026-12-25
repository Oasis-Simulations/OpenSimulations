import { finish } from './build';
import { CHECK, count, title, type FileRead, type ImportResult, type Scan } from './file';
import { Budget, ImportError, LIMITS, plain } from './limits';
import { readOffPage } from './off-page';
import { listPages, type PageInfo } from './pages';
import { askClaude } from './picture/claude';
import { canDraw, fromSource, openPicture, type Picture } from './picture/image';
import { toDraft } from './picture/merge';
import { openPdf } from './read/pdf';
import { drawPage, pageUnderlay, underlay, type Underlay } from './underlay';

export { csvTemplate, exportCsv } from './csv';
export { exportDxf } from './write/dxf';
export { exportPdf } from './write/pdf';
export { ImportError, LIMITS, underlay, type ImportResult, type PageInfo, type Underlay };

export interface ImportOptions {
  page?: number;
  signal?: AbortSignal;
  onProgress?(done: number, text: string): void;
  /** the user's own key, for reading a picture. Sent only to the Claude API. */
  apiKey?: string;
  /** the ID of another model than the usual one, for reading a picture */
  model?: string;
}
export const ACCEPTED = ['.json', '.pdf', '.dxf', '.csv', '.png', '.jpg', '.jpeg', '.webp'] as const;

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
      if (read.scan) return fromScan(name, data, read.scan, options, budget);
      return withPage(read, data, budget);
    }
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp': {
      const key = options.apiKey?.trim();
      if (!key)
        throw new ImportError(
          'needs-key',
          'A picture has no lines or words to read. With your own Claude API key it can be sent to the Claude API and read there. Or draw the one-line in the editor.',
        );
      const picture = await openPicture(data);
      const r = await fromPicture(name, picture, key, options);
      return canDraw() ? { ...r, underlay: { url: URL.createObjectURL(new Blob([data], { type: TYPES[kind] })), w: picture.w, h: picture.h } } : r;
    }
    default:
      throw new ImportError(
        'unknown-type',
        `This kind of file cannot be read. Use one of these: ${ACCEPTED.join(', ')}.${kind === 'dwg' ? ' Save a DWG as DXF in your CAD program first.' : ''}`,
      );
  }
}

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/** The page behind the result, which only the page of the app can draw. */
async function withPage({ result, svg }: FileRead, data: ArrayBuffer, budget: Budget): Promise<ImportResult> {
  const r = result!;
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

async function fromScan(name: string, data: ArrayBuffer, s: Scan, o: ImportOptions, budget: Budget): Promise<ImportResult> {
  const key = o.apiKey?.trim();
  if (!key) throw new ImportError('scan', `${s.first} With your own Claude API key it can be sent to the Claude API and read there. Or draw the one-line in the editor.${s.more}`);
  if (!canDraw()) throw new ImportError('scan', `${s.first} Save the page as a PNG first; a page can only be turned into a picture in the browser app.${s.more}`);
  const doc = await openPdf(data, budget);
  try {
    const { canvas, w } = await drawPage(doc, s.page, 6000, budget);
    const r = await fromPicture(name, fromSource(canvas, canvas.width, canvas.height), key, o, { page: s.page, scale: w / canvas.width });
    canvas.width = canvas.height = 0;
    return { ...r, page: s.page, pages: s.pages, others: s.others, underlay: await pageUnderlay(doc, s.page, 3000, new Budget(o.signal)), notes: [s.first, ...r.notes] };
  } finally {
    await doc.loadingTask.destroy();
  }
}

async function fromPicture(name: string, p: Picture, apiKey: string, o: ImportOptions, at: { page?: number; scale?: number } = {}): Promise<ImportResult> {
  const budget = new Budget(o.signal, o.onProgress, LIMITS.pictureTime);
  const { reading, cuts, notes } = await askClaude(p, { apiKey, model: o.model, budget });
  if (!reading.oneLine && !reading.items.length) throw new ImportError('nothing-found', 'Claude does not see a one-line diagram in this picture.');
  const r = finish(toDraft(reading, cuts, p, { file: name, name: title(name), ...at }));
  budget.report(1, 'Done');
  return { ...r, notes: [`Found ${count(r.doc)}.`, ...notes, 'A model can invent, miss or misread items, and it can sound sure when it is wrong.', CHECK] };
}

/** All pages of a PDF with how well each fits a one-line, for a page picker. */
export async function pdfPages(data: ArrayBuffer, options: Pick<ImportOptions, 'signal' | 'onProgress'> = {}): Promise<PageInfo[]> {
  const doc = await openPdf(data, new Budget(options.signal, options.onProgress));
  try {
    // a longer set gets more time, page for page
    const ms = LIMITS.time * Math.max(1, doc.numPages / LIMITS.pages);
    return await listPages(doc, new Budget(options.signal, options.onProgress, ms), doc.numPages);
  } finally {
    await doc.loadingTask.destroy();
  }
}
