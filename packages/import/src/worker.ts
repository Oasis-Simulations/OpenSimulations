/// <reference lib="webworker" />
import { readFile, type FileKind, type FileRead } from './file';
import { Budget, ImportError } from './limits';

export interface ReadJob {
  kind: FileKind;
  name: string;
  data: ArrayBuffer;
  page?: number;
}
export type ReadReply = { kind: 'ready' } | { kind: 'progress'; done: number; text: string } | { kind: 'done'; read: FileRead } | { kind: 'error'; code: string; text: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (m: ReadReply) => scope.postMessage(m);

scope.onmessage = async ({ data: job }: MessageEvent<ReadJob>) => {
  const budget = new Budget(undefined, (done, text) => reply({ kind: 'progress', done, text }));
  try {
    reply({ kind: 'done', read: await readFile(job.kind, job.name, job.data, { ...(job.page !== undefined ? { page: job.page } : {}), svg: true }, budget) });
  } catch (e) {
    reply(
      e instanceof ImportError
        ? { kind: 'error', code: e.code, text: e.message }
        : { kind: 'error', code: 'broken', text: 'This file could not be read to the end. It may be damaged.' },
    );
  }
};
reply({ kind: 'ready' });
