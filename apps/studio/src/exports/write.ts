import type { Model, OneLine } from '@openline3d/core';
import { compileRoom, layoutSheet } from '@openline3d/layout';

export async function writeFile(kind: 'pdf' | 'dxf' | 'ifc', doc: OneLine, model: Model, equipment: string): Promise<{ data: BlobPart; type: string }> {
  if (kind === 'ifc') {
    const [{ writeIfc }, { registryFor }] = await Promise.all([import('@openline3d/bim'), import('../panes/registry')]);
    return { data: writeIfc(compileRoom(model, registryFor(equipment).catalog), model), type: 'application/x-step' };
  }
  const { exportDxf, exportPdf } = await import('@openline3d/import');
  const layout = layoutSheet(model);
  if (kind === 'dxf') return { data: exportDxf(doc, layout), type: 'image/vnd.dxf' };
  // a copy with a plain ArrayBuffer, which is what a Blob takes
  return { data: new Uint8Array(exportPdf(doc, layout)), type: 'application/pdf' };
}
