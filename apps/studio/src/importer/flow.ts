/** Read a file into a draft. The draft replaces the open document only when the person says so. */
import type { OneLine } from '@openline3d/core';
import { afterReview, originalOf, uncheckedOf, uncheckedText } from '../doc/remarks';
import type { ImportOptions } from '@openline3d/import';
import { openDocument } from '../app/actions';
import type { Studio } from '../app/studio';
import type { ImportJob } from '../app/ui';
import { tighten, type Tight } from './tighten';

let running: AbortController | null = null;

function patch(s: Studio, p: Partial<ImportJob>): void {
  const { importing } = s.ui.getState();
  if (importing) s.ui.setState({ importing: { ...importing, ...p } });
}

export async function startImport(s: Studio, options: Pick<ImportOptions, 'page' | 'apiKey' | 'model'> = {}): Promise<void> {
  const file = s.ui.getState().importing?.file;
  if (!file) return;
  running?.abort();
  const mine = new AbortController();
  running = mine;
  patch(s, { phase: 'reading', result: null, progress: 0, text: 'Reading the file', requestedPage: options.page, page: options.page ?? 1 });
  try {
    const { importFile } = await import('@openline3d/import');
    // the reader may take the buffer away to a worker, and "another page" needs it again
    const result = await importFile(
      { name: file.name, data: file.data.slice(0) },
      { ...options, signal: mine.signal, onProgress: (progress, text) => running === mine && patch(s, { progress, text }) },
    );
    if (running !== mine) return;
    patch(s, { phase: 'review', progress: 1, result, draft: result.doc, pages: result.pages ?? null, page: result.page ?? 1 });
  } catch (e) {
    if (running !== mine || mine.signal.aborted) return;
    const code = e instanceof Error && 'code' in e ? e.code : null;
    // a scan inside a PDF, or a key that was refused: the same question again, with the reason
    if ((code === 'scan' && !options.apiKey) || code === 'key') return patch(s, { phase: 'key', text: (e as Error).message });
    patch(s, { phase: 'error', text: e instanceof Error && e.message ? e.message : 'The reader stopped and gave no reason. Try the file again, or draw the one-line by hand.' });
  }
}

export function cancelImport(s: Studio): void {
  running?.abort();
  running = null;
  s.ui.setState({ importing: null });
}

export function setDraft(s: Studio, draft: OneLine): void {
  patch(s, { draft });
}

const PLACE_TEXT: Readonly<Record<Tight['how'], string>> = {
  same: '',
  closer: ' The items stand closer together than on the page, so that their names are larger.',
  anew: ' The items are arranged anew, because their names were too small to read as the page has them.',
};

/** The draft becomes the open document. What nobody checked stays marked in it. */
export function acceptDraft(s: Studio): void {
  const { importing: job, key } = s.ui.getState();
  if (!job?.draft || !job.result) return;
  const read = job.result.doc;
  const edited = job.purpose === 'edit';
  if (edited && job.draft === read) return cancelImport(s);
  running = null;
  // on a phone, where one pane shows at a time: the room is what was asked for
  s.ui.setState({ narrow: 'room' });
  const kind = job.draft.origin?.kind;
  // a changed sample is the person's own drawing, and the scenarios of the sample may not fit it any more
  const checked: OneLine =
    job.purpose === 'import' || kind === 'import'
      ? afterReview(read, job.draft)
      : kind === 'sample'
        ? { ...job.draft, origin: { ...job.draft.origin, kind: 'manual' } }
        : job.draft;
  // page and drawing lie on each other until here, and nobody compares the two any more
  const { doc, how, legible }: Tight = job.purpose === 'import' ? tighten(checked) : { doc: checked, how: 'same', legible: true };
  const open = uncheckedOf(doc).length;
  const rest = open ? ` ${uncheckedText(open, originalOf(doc))}: they are listed under Problems.` : '';
  openDocument(s, doc, {
    how: `${edited ? `The changes to ${doc.name} are in the room.` : `${doc.name} is built from your ${originalOf(doc)}.`}${PLACE_TEXT[how]}${legible ? '' : ' The sheet is large: zoom in to read all names.'}${rest}`,
    key: edited ? key : null,
  });
}
