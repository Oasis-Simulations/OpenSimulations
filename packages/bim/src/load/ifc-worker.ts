/// <reference lib="webworker" />
import { Constructors, IfcAPI, LogLevel, SchemaNames } from 'web-ifc';
import { readIfc, type RawBuilding } from './ifc-read';

export interface WorkerJob {
  bytes: ArrayBuffer;
  wasmUrl: string;
  maxTriangles: number;
}
export type WorkerReply = { kind: 'progress'; done: number; text: string } | { kind: 'done'; raw: RawBuilding } | { kind: 'error'; text: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (m: WorkerReply, transfer: Transferable[] = []) => scope.postMessage(m, transfer);

scope.onmessage = async (e: MessageEvent<WorkerJob>) => {
  const { bytes, wasmUrl, maxTriangles } = e.data;
  const api = new IfcAPI();
  try {
    await api.Init((path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path), true);
  } catch {
    reply({ kind: 'error', text: `The IFC reader could not start, because web-ifc.wasm did not load from ${wasmUrl}.` });
    return;
  }
  try {
    api.SetLogLevel(LogLevel.LOG_LEVEL_OFF);
    const steps = readIfc(api, new Uint8Array(bytes), { maxTriangles, library: { Constructors, SchemaNames } });
    for (;;) {
      const s = steps.next();
      if (s.done) {
        const buffers = s.value.meshes.flatMap((m) => [m.position.buffer, m.normal.buffer, m.color.buffer, m.index.buffer, m.runs.buffer] as ArrayBuffer[]);
        reply({ kind: 'done', raw: s.value }, buffers);
        return;
      }
      reply({ kind: 'progress', ...s.value });
    }
  } catch (err) {
    reply({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
  }
};
