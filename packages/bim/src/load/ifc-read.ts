/** Reads an IFC file with web-ifc. Runs in a worker in the browser and directly in Node. */
import type * as WebIfc from 'web-ifc';
import type { IfcAPI } from 'web-ifc';
import { Collector, count, type ElementMeta, type Merged, type Rgba } from './merge';
import { OWN_FRONT, OWN_SET } from '../own';
import { dropBroken } from './step-scan';
import { isTagProperty, Texts } from './tag-texts';

export interface RawBuilding extends Merged {
  name: string;
  levels: { name: string; y: number }[];
}
export interface ReadOptions {
  maxTriangles: number;
  /** the library itself, for its tables of each IFC version */
  library: Pick<typeof WebIfc, 'Constructors' | 'SchemaNames'>;
}
export class BuildingError extends Error {
  override name = 'BuildingError';
}

/** Products that are not things a person sees in the building. */
const HIDDEN = [
  'IfcOpeningElement',
  'IfcOpeningStandardCase',
  'IfcSpace',
  'IfcExternalSpatialElement',
  'IfcSpatialZone',
  'IfcAnnotation',
  'IfcGrid',
  'IfcVirtualElement',
  'IfcDistributionPort',
  'IfcPort',
  'IfcProjectionElement',
  'IfcVoidingFeature',
  'IfcReferent',
  'IfcAlignment',
];
const CONTAINERS = new Set(['IfcProject', 'IfcSite', 'IfcBuilding', 'IfcBuildingStorey', 'IfcFacility', 'IfcFacilityPart']);

const SLICE = 40;
const CONTROL_TYPES =
  /^IfcFlow(Controller|Terminal|Fitting|Segment|MovingDevice|StorageDevice|TreatmentDevice)$|^IfcEnergyConversionDevice$|^IfcDistribution(Flow|Control)?Element$|^IfcElectricDistributionPoint$/;

type Raw = { value?: unknown; type?: number } | null | undefined;

function afterComments(s: string): string {
  let rest = s.trimStart();
  while (rest.startsWith('/*')) {
    const end = rest.indexOf('*/', 2);
    if (end < 0) return '';
    rest = rest.slice(end + 2).trimStart();
  }
  return rest;
}

/** Check the first bytes, so a wrong file gives a plain answer and not a crash in the reader. */
export function checkIfc(bytes: Uint8Array): string[] {
  const text = new TextDecoder('latin1');
  const head = text.decode(bytes.subarray(0, 4096)).replace(/^ï»¿/, '');
  if (head.startsWith('PK')) throw new BuildingError('This is a zipped file. Unzip it and open the .ifc file inside.');
  if (/^\s*<\?xml/.test(head)) throw new BuildingError('This is an ifcXML file. Export the model as a plain .ifc file.');
  if (!/^ISO-10303-21\s*;/.test(afterComments(head))) throw new BuildingError('This is not an IFC file. An IFC file starts with ISO-10303-21.');
  const notes: string[] = [];
  if (!/END-ISO-10303-21\s*;?\s*$/.test(text.decode(bytes.subarray(-256)).replace(/\0+$/, '')))
    notes.push('The file ends too early. It may be cut off, so parts of the building can be missing.');
  return notes;
}

/** How many attributes each entity has in the IFC version the file names. */
function attributesOf(api: IfcAPI, bytes: Uint8Array, { Constructors, SchemaNames }: ReadOptions['library']): (name: string) => number | undefined {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536));
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(head)?.[1]?.toUpperCase();
  const table = (Constructors as Record<number, Record<number, (a: unknown) => unknown> | undefined>)[SchemaNames.findIndex((names) => names.includes(schema ?? ''))];
  return (name) => {
    const make = table?.[api.GetTypeCodeFromName(name)];
    if (!make) return undefined;
    // the table only holds functions that build an entity from its attributes, so count those it asks for
    let n = 0;
    const asked = new Proxy([], {
      get: (_, key) => {
        n = Math.max(n, Number(key) + 1);
        return null;
      },
    });
    make(asked);
    return n;
  };
}

/** A generator: it stops between slices so that the page or worker can report progress and be stopped. */
export function* readIfc(api: IfcAPI, bytes: Uint8Array, options: ReadOptions): Generator<{ done: number; text: string }, RawBuilding, void> {
  const notes = checkIfc(bytes);
  yield { done: 0.02, text: 'Opening the file' };
  const { bytes: clean, dropped } = dropBroken(bytes, attributesOf(api, bytes, options.library));
  if (dropped)
    notes.push(
      `${count(dropped, 'line')} of the file ${dropped === 1 ? 'is' : 'are'} damaged and ${dropped === 1 ? 'was' : 'were'} left out, so parts of the building can be missing.`,
    );
  let model = -1;
  try {
    model = api.OpenModel(clean, { COORDINATE_TO_ORIGIN: false, CIRCLE_SEGMENTS: 12 });
  } catch {
    model = -1;
  }
  if (model < 0) throw new BuildingError('The IFC file could not be read. It is damaged, or its version is not IFC2X3 or IFC4.');
  try {
    return yield* readModel(api, model, notes, options);
  } catch (e) {
    if (e instanceof BuildingError) throw e;
    if (e instanceof WebAssembly.RuntimeError) throw new BuildingError('The IFC reader stopped in the middle of this file. The file is damaged.');
    throw new BuildingError(`The IFC file could not be read: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    try {
      api.CloseModel(model);
    } catch {
      // a reader that has crashed cannot close its model; its memory goes with the worker
    }
  }
}

function* readModel(api: IfcAPI, model: number, notes: string[], options: ReadOptions): Generator<{ done: number; text: string }, RawBuilding, void> {
  const code = (n: string) => api.GetTypeCodeFromName(n.toUpperCase());
  const list = (type: string, sub = false): number[] => {
    const c = code(type);
    if (!c) return [];
    const v = api.GetLineIDsWithType(model, c, sub);
    const out: number[] = [];
    for (let i = 0; i < v.size(); i++) out.push(v.get(i));
    return out;
  };
  const args = (id: number): Raw[] => {
    try {
      return (api.GetRawLineData(model, id)?.arguments ?? []) as Raw[];
    } catch {
      return [];
    }
  };
  const str = (r: Raw): string | undefined => (r && typeof r.value === 'string' ? r.value : undefined);
  const ref = (r: Raw): number => (r && r.type === 5 && typeof r.value === 'number' ? r.value : 0);
  const refs = (r: Raw): number[] => (Array.isArray(r) ? (r as Raw[]).map(ref).filter((x) => x > 0) : []);
  const typeNames = new Map<number, string>();
  const className = (id: number): string => {
    const c = api.GetLineType(model, id) as number;
    let n = typeNames.get(c);
    if (n === undefined) typeNames.set(c, (n = api.GetNameFromTypeCode(c) || 'IfcProduct'));
    return n;
  };

  const schema = api.GetModelSchema(model);
  if (/4X3/i.test(schema)) notes.push('The file is IFC4X3. Buildings in it load, but roads, rails and bridges may not.');

  const hidden = new Set(HIDDEN.flatMap((t) => list(t, true)));
  const products = list('IfcProduct', true).filter((id) => !hidden.has(id));
  if (!products.length) throw new BuildingError('The IFC file has no building elements in it.');
  // web-ifc looks for the units for ever when they are not there
  if (!list('IfcProject').some((id) => list('IfcUnitAssignment').includes(ref(args(id)[8]))))
    throw new BuildingError('The IFC file does not say which units it uses, so it cannot be drawn to scale. It may be damaged.');

  // ---------------------------------------------------------------- structure
  yield { done: 0.06, text: 'Reading levels' };
  const up = new Map<number, number>();
  for (const id of list('IfcRelAggregates')) {
    const a = args(id);
    for (const child of refs(a[5])) up.set(child, ref(a[4]));
  }
  for (const id of list('IfcRelContainedInSpatialStructure')) {
    const a = args(id);
    for (const child of refs(a[4])) if (!up.has(child)) up.set(child, ref(a[5]));
  }
  const storeys = list('IfcBuildingStorey').map((id) => {
    const a = args(id);
    return { id, name: str(a[2])?.trim() || str(a[7])?.trim() || `Level ${id}`, y: placementHeight(ref(a[5])) };
  });
  // heights come from the placement, because the Elevation attribute is often left at 0
  function placementHeight(placement: number): number {
    let y = 0;
    const seen = new Set<number>();
    for (let p = placement; p && !seen.has(p); ) {
      seen.add(p);
      const a = args(p);
      const axis = args(ref(a[1]));
      const at = args(ref(axis[0]))[0] as unknown;
      if (Array.isArray(at)) {
        const v = (at[2] as Raw)?.value;
        const n = typeof v === 'number' ? v : Number(v);
        if (Number.isFinite(n)) y += n;
      }
      p = ref(a[0]);
    }
    return y;
  }
  storeys.sort((a, b) => a.y - b.y || a.id - b.id);
  const storeyIndex = new Map(storeys.map((s, i) => [s.id, i]));
  const levelOf = (id: number): number => {
    const seen = new Set<number>();
    for (let x: number | undefined = id; x && !seen.has(x); x = up.get(x)) {
      const s = storeyIndex.get(x);
      if (s !== undefined) return s;
      seen.add(x);
    }
    return -1;
  };

  // ---------------------------------------------------------------- shapes
  const slot = new Map(products.map((id, i) => [id, i]));
  const collector = new Collector(options.maxTriangles);
  const front = new Map<number, [number, number, number]>();
  let failed = 0;
  let empty = 0;
  let uncoloured = 0;
  const shaped = products.filter((id) => ref(args(id)[6]) > 0);
  for (let i = 0; i < shaped.length; i += SLICE) {
    const slice = shaped.slice(i, i + SLICE);
    const drawn = new Set<number>();
    const draw = (ids: number[]) =>
      api.StreamMeshes(model, ids, (mesh) => {
        const n = mesh.geometries.size();
        for (let k = 0; k < n; k++) {
          const placed = mesh.geometries.get(k);
          const geo = api.GetGeometry(model, placed.geometryExpressID);
          const verts = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
          const index = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
          const e = slot.get(mesh.expressID);
          if (e !== undefined && index.length) {
            const m = placed.flatTransformation;
            drawn.add(mesh.expressID);
            const { x, y, z, w } = placed.color;
            // web-ifc paints pure white when the file gives no colour
            const plain = x === 1 && y === 1 && z === 1 && w === 1;
            if (plain) uncoloured++;
            collector.add(e, verts, 6, index, m, plain ? tint(className(mesh.expressID)) : [linear(x), linear(y), linear(z), w >= 0.99 ? 1 : Math.max(0.12, w)]);
            if (!front.has(e)) {
              const f: [number, number, number] = [-m[4]!, -m[5]!, -m[6]!];
              const l = Math.hypot(...f);
              if (l > 0 && Math.abs(f[1] / l) < 0.1) front.set(e, [f[0] / l, 0, f[2] / l]);
            }
          }
          geo.delete();
        }
      });
    try {
      draw(slice);
    } catch {
      // one bad shape must not lose its neighbours
      for (const id of slice) {
        if (drawn.has(id)) continue;
        try {
          draw([id]);
        } catch {
          failed++;
          drawn.add(id);
        }
      }
    }
    for (const id of slice) if (!drawn.has(id)) empty++;
    const n = Math.min(i + SLICE, shaped.length);
    yield { done: 0.08 + 0.62 * (n / shaped.length), text: `Building shapes: ${n.toLocaleString('en-US')} of ${shaped.length.toLocaleString('en-US')}` };
  }
  if (failed + empty) notes.push(`${count(failed + empty, 'element')} could not be drawn, because the shape is missing, empty or of a kind this reader does not know.`);
  if (uncoloured) notes.push('Some elements have no colour in the file. They are drawn in a plain colour for their kind.');

  // ---------------------------------------------------------------- names and tags
  yield { done: 0.72, text: 'Reading names and tags' };
  const texts = new Map<number, Texts>();
  const wanted = new Set<number>();
  for (const id of products) {
    if (collector.has(slot.get(id)!)) {
      const seen = new Set<number>();
      for (let x: number | undefined = id; x && slot.has(x) && !seen.has(x); x = up.get(x)) {
        seen.add(x);
        wanted.add(x);
      }
    }
  }
  if (!wanted.size) throw new BuildingError('The IFC file has building elements, but none of them has a shape that can be drawn.');
  for (const id of wanted) {
    const a = args(id);
    const t = new Texts();
    t.add('Name', str(a[2]));
    if (!CONTAINERS.has(className(id))) t.add('Tag', str(a[7]));
    texts.set(id, t);
  }
  const setCache = new Map<number, [string, string][]>();
  const tagsIn = (set: number): [string, string][] => {
    let found = setCache.get(set);
    if (found) return found;
    found = [];
    setCache.set(set, found);
    if (className(set) !== 'IfcPropertySet') return found;
    for (const p of refs(args(set)[4])) {
      const a = args(p);
      const name = str(a[0]);
      if (!name || !isTagProperty(name)) continue;
      const v = a[2];
      const value = v && (typeof v.value === 'string' || typeof v.value === 'number') ? String(v.value) : undefined;
      if (value) found.push([name, value]);
    }
    return found;
  };
  const known = new Set<number>();
  const saysFront = (set: number) =>
    className(set) === 'IfcPropertySet' && str(args(set)[2]) === OWN_SET && refs(args(set)[4]).some((p) => str(args(p)[0]) === 'Front' && args(p)[2]?.value === OWN_FRONT);
  const rels = list('IfcRelDefinesByProperties');
  for (let i = 0; i < rels.length; i++) {
    if (i % 4000 === 3999) yield { done: 0.74 + 0.14 * (i / rels.length), text: 'Reading names and tags' };
    const a = args(rels[i]!);
    const targets = refs(a[4]).filter((x) => wanted.has(x));
    if (!targets.length) continue;
    const sets = Array.isArray(a[5]) ? refs(a[5]) : [ref(a[5])];
    for (const set of sets) for (const [k, v] of set ? tagsIn(set) : []) for (const t of targets) texts.get(t)!.add(k, v);
    if (sets.some((set) => set && saysFront(set))) for (const t of targets) known.add(t);
  }
  for (const id of wanted) texts.get(id)!.add('ObjectType', str(args(id)[4]));
  const typeClass = new Map<number, string>();
  for (const id of list('IfcRelDefinesByType')) {
    const a = args(id);
    const targets = refs(a[4]).filter((x) => wanted.has(x));
    const type = ref(a[5]);
    if (!type || !targets.length) continue;
    const ta = args(type);
    const cls = className(type);
    const more = refs(ta[5]).flatMap(tagsIn);
    for (const t of targets) {
      typeClass.set(t, cls);
      const x = texts.get(t)!;
      x.add('Type', str(ta[2]));
      for (const [k, v] of more) x.add(k === 'Mark' ? 'Type Mark' : k, v);
    }
  }

  // ---------------------------------------------------------------- result
  yield { done: 0.9, text: 'Putting the building together' };
  const guids = new Set<string>();
  const meta: ElementMeta[] = products.map((id, i) => {
    if (!wanted.has(id)) return { id: '', name: '', type: '', texts: [], sources: [], level: -1, parent: -1 };
    const a = args(id);
    let guid = str(a[0]) || `#${id}`;
    if (guids.has(guid)) guid = `${guid}#${id}`;
    guids.add(guid);
    let type = className(id);
    // IFC2X3 puts most equipment in a few broad classes and names the real one on the type
    const t = typeClass.get(id);
    if (t && CONTROL_TYPES.test(type) && t.endsWith('Type')) type = t.slice(0, -4);
    const p = up.get(id);
    return {
      id: guid,
      name: str(a[2])?.trim() || type,
      type,
      ...texts.get(id)!.done(),
      level: levelOf(id),
      parent: p !== undefined && wanted.has(p) && !CONTAINERS.has(className(p)) ? slot.get(p)! : -1,
      ...(front.has(i) ? { front: front.get(i)!, ...(known.has(id) ? { frontKnown: true } : {}) } : {}),
    };
  });
  const merged = collector.finish(meta);
  const unit = lengthUnit();
  function lengthUnit(): number {
    for (const id of list('IfcUnitAssignment')) {
      for (const u of refs(args(id)[0])) {
        const a = args(u);
        // the reader drops the leading `*` of an SI unit, so its parts are found by value
        const words = a.map((x) => (x?.type === 3 ? x.value : undefined));
        if (!words.includes('LENGTHUNIT')) continue;
        if (className(u) === 'IfcSIUnit') return prefixOf(words);
        if (className(u) === 'IfcConversionBasedUnit') {
          const f = args(ref(a[3]));
          const n = Number(f[0]?.value);
          if (n > 0) return n * prefixOf(args(ref(f[1])).map((x) => x?.value));
        }
      }
    }
    notes.push('The file does not say which length unit it uses. Metres are assumed.');
    return 1;
  }
  const project = list('IfcProject').map((id) => args(id));
  const name = project.map((a) => str(a[2])?.trim() || str(a[5])?.trim()).find((x) => useful(x)) ?? '';
  return { ...merged, notes: [...notes, ...merged.notes], name, levels: storeys.map((s) => ({ name: s.name, y: s.y * unit - merged.offset[1] })) };
}

const PREFIX: Record<string, number> = { KILO: 1000, DECI: 0.1, CENTI: 0.01, MILLI: 0.001 };
const prefixOf = (words: readonly unknown[]) => words.map((w) => PREFIX[String(w)]).find((x) => x !== undefined) ?? 1;
const useful = (x: string | undefined) => !!x && !/^(\d+|project number|project name)$/i.test(x);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A quiet colour for an element whose file gives none. */
function tint(type: string): Rgba {
  const c = (hex: number, a = 1): Rgba => [linear(((hex >> 16) & 255) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255), a];
  if (/Window|CurtainWall/.test(type)) return c(0x9fb6c4, 0.35);
  if (/Door/.test(type)) return c(0x8a7f72);
  if (/Slab|Footing|Pile|Site|Geographic/.test(type)) return c(0xa9aca9);
  if (/Wall|Covering|Roof|Ceiling/.test(type)) return c(0xdcdcd8);
  if (/Column|Beam|Member|Plate/.test(type)) return c(0x9aa0a6);
  if (/Electric|Transformer|Switch|Protective|Outlet|Light/.test(type)) return c(0xb9bfc4);
  if (/Cable/.test(type)) return c(0x8d9499);
  if (/Pipe|Pump|Valve|Boiler|Chiller|Tank/.test(type)) return c(0x7f9bb0);
  if (/Duct|Air|Fan|Unitary|Coil|Damper/.test(type)) return c(0xb4c0bd);
  return c(0xc4c6c6);
}
