import type { Building, LoadOptions } from '../types';
import { makeBuilding, sizeText } from './building';
import { aborted, loadIfc } from './ifc';
import { BuildingError } from './ifc-read';

const MAX_BYTES = 512 * 1024 * 1024;
const LARGE = 150 * 1024 * 1024;
const MAX_TRIANGLES = 8_000_000;

/** Load an IFC, GLB or self-contained glTF file. Throws `BuildingError` with a text for the user, or the abort reason. */
export async function loadBuilding(data: ArrayBuffer, name: string, options: LoadOptions = {}): Promise<Building> {
  const started = performance.now();
  const max = options.maxBytes ?? MAX_BYTES;
  if (options.signal?.aborted) throw aborted(options.signal);
  if (!data.byteLength) throw new BuildingError('The file is empty.');
  if (data.byteLength > max)
    throw new BuildingError(
      `The file is ${sizeText(data.byteLength)}. The limit is ${sizeText(max)}. Export only the electrical rooms, or only the levels you need, and try again.`,
    );
  const kind = formatOf(new Uint8Array(data, 0, Math.min(64, data.byteLength)), name);
  const triangles = options.maxTriangles ?? MAX_TRIANGLES;
  const title = name.replace(/^.*[\\/]/, '').replace(/\.(ifc|glb|gltf)$/i, '');
  const large = data.byteLength > LARGE ? [`The file is ${sizeText(data.byteLength)}. Loading and moving around can be slow.`] : [];
  let building: Building;
  if (kind === 'ifc') {
    const raw = await loadIfc(data, options, triangles);
    raw.notes.unshift(...large);
    building = makeBuilding(raw, 'ifc', raw.name || title, started);
  } else {
    const { readGltf } = await import('./gltf');
    const { raw, extra } = await readGltf(data, options, triangles);
    raw.notes.unshift(...large);
    building = makeBuilding(raw, 'glb', raw.name || title, started, extra);
  }
  if (options.signal?.aborted) {
    building.dispose();
    throw aborted(options.signal);
  }
  options.onProgress?.(1, 'Ready');
  return building;
}

/** The content decides, not the name: files are often renamed. */
function formatOf(head: Uint8Array, name: string): 'ifc' | 'gltf' {
  const text = new TextDecoder('latin1').decode(head);
  if (text.startsWith('glTF')) return 'gltf';
  if (/ISO-10303-21/.test(text)) return 'ifc';
  if (/^\s*(ï»¿)?\s*\{/.test(text)) return 'gltf';
  if (/\.(glb|gltf)$/i.test(name)) throw new BuildingError('This is not a GLB file. It may be damaged or renamed.');
  if (/\.ifc$/i.test(name) || text.startsWith('PK') || text.startsWith('<?xml')) return 'ifc';
  if (/\.(rvt|rfa|nwd|nwc|nwf|dwg|dxf|skp|3dm|step|stp|obj|fbx)$/i.test(name))
    throw new BuildingError(`A ${name.split('.').pop()!.toUpperCase()} file cannot be opened here. Export the model as IFC or GLB first.`);
  throw new BuildingError('This is not a building model that can be opened here. Use an IFC or GLB file.');
}
