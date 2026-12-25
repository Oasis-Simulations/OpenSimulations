/** Runs the reader away from the page, so that the page stays alive and Cancel works on any file. */
import { readFile, type FileKind, type FileRead } from './file';
import { ImportError, LIMITS, type Budget } from './limits';
import type { ReadJob, ReadReply } from './worker';

/** The worker looks at the clock itself. This is for the case that it does not get to it. */
const GRACE = 3000;

export async function readOffPage(kind: FileKind, name: string, data: ArrayBuffer, page: number | undefined, budget: Budget): Promise<FileRead> {
  // the first report of progress may have cancelled it
  budget.now();
  const here = () => readFile(kind, name, data, { ...(page !== undefined ? { page } : {}), svg: typeof document !== 'undefined' }, budget);
  if (typeof Worker !== 'function' || typeof document !== 'object') return here();
  return new Promise((ok, no) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return here().then(ok, no);
    }
    let ready = false;
    const end = (then: () => void) => {
      clearTimeout(timer);
      budget.signal?.removeEventListener('abort', stop);
      // this also ends the worker of pdf.js inside it, and frees all memory of the file
      worker.terminate();
      worker.onmessage = worker.onerror = null;
      then();
    };
    const fail = (code: string, text: string) => end(() => no(new ImportError(code, text)));
    const stop = () => fail('aborted', 'The import was cancelled.');
    const timer = setTimeout(
      () => fail('time', `This file takes longer than ${LIMITS.time / 1000} seconds to read. Save only the one-line page as its own file and try again.`),
      budget.left + GRACE,
    );
    worker.onmessage = ({ data: m }: MessageEvent<ReadReply>) => {
      if (m.kind === 'ready') {
        ready = true;
        // a copy, so that the caller can still use the file
        const copy = data.slice(0);
        worker.postMessage({ kind, name, data: copy, ...(page !== undefined ? { page } : {}) } satisfies ReadJob, [copy]);
      } else if (m.kind === 'progress') budget.report(m.done, m.text);
      else if (m.kind === 'done') end(() => ok(m.read));
      else if (m.kind === 'error') fail(m.code, m.text);
      // anything else is pdf.js, which talks to the page as soon as it runs in a worker
    };
    worker.onerror = (e) => {
      e.preventDefault();
      // A page that may not start workers can still read. A worker that ran and fell over must not
      // be tried again here, where it would take the page with it.
      if (ready) fail('broken', 'The reader ran out of memory or stopped on this file. Save only the one-line page as its own file and try again.');
      else end(() => void here().then(ok, no));
    };
    budget.signal?.addEventListener('abort', stop, { once: true });
  });
}
