import type { LoadOptions } from '../types';
import { BuildingError, checkIfc, readIfc, type RawBuilding } from './ifc-read';
import type { WorkerJob, WorkerReply } from './ifc-worker';

export async function loadIfc(data: ArrayBuffer, options: LoadOptions, maxTriangles: number): Promise<RawBuilding> {
  checkIfc(new Uint8Array(data));
  return typeof Worker === 'function' && typeof document === 'object' ? inWorker(data, options, maxTriangles) : inPlace(data, options, maxTriangles);
}

export function aborted(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Loading was stopped.', 'AbortError');
}

/**
 * The worker keeps the page alive on a large or broken file. Ending it also frees every byte the
 * reader used, which closing a model does not do.
 */
function inWorker(data: ArrayBuffer, options: LoadOptions, maxTriangles: number): Promise<RawBuilding> {
  const { signal, onProgress, wasmPath, stallMs = 90_000 } = options;
  const wasmUrl = wasmPath === undefined ? new URL('web-ifc/web-ifc.wasm', import.meta.url).href : new URL(`${wasmPath.replace(/\/*$/, '/')}web-ifc.wasm`, document.baseURI).href;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ifc-worker.ts', import.meta.url), { type: 'module' });
    let timer: ReturnType<typeof setTimeout>;
    let last = 'Starting the IFC reader';
    const end = (f: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      f();
    };
    const stop = () => end(() => reject(aborted(signal!)));
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => end(() => reject(new BuildingError(`Loading stopped after ${Math.ceil(stallMs / 1000)} seconds without progress (${last}). The file may be damaged.`))),
        stallMs,
      );
    };
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.kind === 'progress') {
        last = m.text;
        wait();
        onProgress?.(m.done, m.text);
      } else if (m.kind === 'done') end(() => resolve(m.raw));
      else end(() => reject(new BuildingError(m.text)));
    };
    worker.onerror = (e) => end(() => reject(new BuildingError(`The IFC reader stopped${e.message ? `: ${e.message}` : ' or could not start'}.`)));
    signal?.addEventListener('abort', stop);
    wait();
    // a copy, so that the caller can still use the file
    const bytes = data.slice(0);
    worker.postMessage({ bytes, wasmUrl, maxTriangles } satisfies WorkerJob, [bytes]);
  });
}

async function inPlace(data: ArrayBuffer, { signal, onProgress, wasmPath }: LoadOptions, maxTriangles: number): Promise<RawBuilding> {
  const mod = await import('web-ifc');
  const library = 'IfcAPI' in mod ? mod : (mod as { default: typeof import('web-ifc') }).default;
  const { IfcAPI, LogLevel } = library;
  const api = new IfcAPI();
  if (wasmPath) api.SetWasmPath(wasmPath.replace(/\/*$/, '/'), true);
  await api.Init(undefined, true);
  api.SetLogLevel(LogLevel.LOG_LEVEL_OFF);
  try {
    const steps = readIfc(api, new Uint8Array(data), { maxTriangles, library });
    for (;;) {
      signal?.throwIfAborted();
      const s = steps.next();
      if (s.done) return s.value;
      onProgress?.(s.value.done, s.value.text);
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    try {
      api.Dispose();
    } catch {
      // a reader that has crashed cannot clean up; it is dropped with its memory
    }
  }
}
