/** Reads GLB and self-contained glTF files with three's loader. Nothing in the file can make a network request. */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { LoadOptions } from '../types';
import { aborted } from './ifc';
import { BuildingError, type RawBuilding } from './ifc-read';
import { Collector, count, ELSEWHERE, median, type ElementMeta, type Rgba } from './merge';
import { fromDataUrl, pictureSize } from './picture-size';
import { isTagProperty, isWeak, squash, Texts } from './tag-texts';

interface Json {
  asset?: { version?: string; generator?: string };
  scene?: number;
  scenes?: { name?: string; nodes?: number[] }[];
  nodes?: { name?: string; children?: number[]; extras?: unknown; mesh?: number; skin?: number; weights?: unknown; extensions?: Record<string, unknown> }[];
  meshes?: { primitives?: Primitive[]; weights?: unknown }[];
  materials?: Record<string, unknown>[];
  textures?: { source?: number; extensions?: Record<string, { source?: number }> }[];
  images?: { uri?: string; bufferView?: number }[];
  buffers?: { uri?: string; byteLength?: number }[];
  bufferViews?: View[];
  accessors?: Accessor[];
  skins?: unknown;
  animations?: unknown;
  extensionsRequired?: string[];
}
interface Primitive {
  attributes?: Record<string, number>;
  indices?: number;
  targets?: unknown;
}
interface View {
  buffer?: number;
  byteOffset?: number;
  byteLength?: number;
  byteStride?: number;
  extensions?: { EXT_meshopt_compression?: { buffer?: number; byteOffset?: number; byteLength?: number; byteStride?: number; count?: number } };
}
interface Accessor {
  count?: number;
  type?: string;
  componentType?: number;
  bufferView?: number;
  byteOffset?: number;
  sparse?: { count?: number };
}

/** What a model may ask for. A file of 1 KB can name lists of a billion points that it does not hold. */
export const GLB_LIMITS = {
  /** bytes of the description */
  json: 128 * 1024 * 1024,
  /** brackets inside brackets in the description */
  nesting: 100,
  /** entries of one list in the description */
  entries: 400_000,
  /** parts inside parts */
  depth: 300,
  /** numbers in all lists of points together */
  values: 400_000_000,
  /** corners that have to be placed when each shape is drawn as often as the file asks */
  placed: 120_000_000,
  /** pixels of one surface picture */
  pixels: 70_000_000,
} as const;
const million = (n: number) => `${Math.round(n / 1e6).toLocaleString('en-US')} million`;

const damaged = (why: string) => new BuildingError(`The GLB file is damaged: ${why}.`);
/** Keep pictures on this many shapes at most. Each one is a draw call of its own. */
const MAX_TEXTURED = 150;

function open(data: ArrayBuffer): { json: Json; bin: Uint8Array | null } {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  const parse = (b: Uint8Array): Json => {
    if (b.length > GLB_LIMITS.json)
      throw new BuildingError(
        `The description in this file has ${Math.round(b.length / 1048576)} MB. The limit is ${GLB_LIMITS.json / 1048576} MB. Export fewer parts and try again.`,
      );
    if (nesting(b) > GLB_LIMITS.nesting) throw damaged(`its description is nested more than ${GLB_LIMITS.nesting} deep`);
    let j: unknown;
    try {
      j = JSON.parse(new TextDecoder().decode(b));
    } catch {
      throw damaged('its description cannot be read');
    }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw damaged('its description cannot be read');
    return j as Json;
  };
  if (bytes[0] !== 0x67) return { json: parse(bytes), bin: null };
  if (data.byteLength < 20) throw damaged('it is too short');
  if (view.getUint32(4, true) !== 2) throw new BuildingError('This GLB file is version 1. Export it again as glTF 2.0.');
  let json: Json | null = null;
  let bin: Uint8Array | null = null;
  for (let at = 12; at + 8 <= data.byteLength; ) {
    const len = view.getUint32(at, true);
    const kind = view.getUint32(at + 4, true);
    if (at + 8 + len > data.byteLength) throw damaged('it ends too early');
    const chunk = bytes.subarray(at + 8, at + 8 + len);
    if (kind === 0x4e4f534a) json ??= parse(chunk);
    else if (kind === 0x004e4942) bin ??= chunk;
    at += 8 + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw damaged('it has no description');
  return { json, bin };
}

/** How deep the brackets of a JSON text go. The parser takes any depth, and the code after it would not. */
function nesting(b: Uint8Array): number {
  let at = 0;
  let most = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c === 0x22) {
      for (i++; i < b.length && b[i] !== 0x22; i++) if (b[i] === 0x5c) i++;
    } else if (c === 0x7b || c === 0x5b) most = Math.max(most, ++at);
    else if (c === 0x7d || c === 0x5d) at--;
  }
  return most;
}

const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const whole = (x: unknown, or?: number): number => {
  const n = x ?? or;
  if (!Number.isInteger(n) || (n as number) < 0) throw damaged('a length in it is not a whole number');
  return n as number;
};

/** Holds every list of points against the bytes that are really there, before anything makes room for it. */
function measure(json: Json, bin: Uint8Array | null): void {
  for (const [k, v] of Object.entries(json))
    if (Array.isArray(v) && v.length > GLB_LIMITS.entries)
      throw new BuildingError(
        `This file has ${v.length.toLocaleString('en-US')} ${k}. The limit is ${GLB_LIMITS.entries.toLocaleString('en-US')}. Export only the rooms you need, and try again.`,
      );
  const buffers = (json.buffers ?? []).map((b, i) => (b.uri !== undefined ? Math.floor(((b.uri.length - b.uri.indexOf(',') - 1) * 3) / 4) : i === 0 && bin ? bin.length : 0));
  const holds = (v: { buffer?: number; byteOffset?: number; byteLength?: number }) => {
    if (whole(v.byteOffset, 0) + whole(v.byteLength) > (buffers[whole(v.buffer)] ?? -1)) throw damaged('a list of points is longer than the file');
  };
  let values = 0;
  const views = (json.bufferViews ?? []).map((v) => {
    const packed = v.extensions?.EXT_meshopt_compression;
    if (!packed) {
      holds(v);
      return v;
    }
    holds(packed);
    const size = whole(packed.count) * whole(packed.byteStride);
    values += size / 4;
    return { ...v, byteLength: size };
  });
  for (const a of json.accessors ?? []) {
    const n = whole(a.count);
    const one = (WIDTH[a.type ?? ''] ?? 0) * (BYTES[a.componentType ?? 0] ?? 0);
    if (!one) throw damaged('a list of points is of an unknown kind');
    values += n * WIDTH[a.type!]!;
    if (a.bufferView === undefined) {
      if (n && !a.sparse) throw damaged('a list of points has no data');
      continue;
    }
    const v = views[whole(a.bufferView)];
    if (!v) throw damaged('a list of points has no data');
    if (n && whole(a.byteOffset, 0) + (n - 1) * (whole(v.byteStride, 0) || one) + one > v.byteLength!) throw damaged('a list of points is longer than its data');
  }
  if (values > GLB_LIMITS.values)
    throw new BuildingError(
      `The lists of points in this file hold ${million(values)} numbers. The limit is ${million(GLB_LIMITS.values)}. Export only the rooms you need, and try again.`,
    );
  // one shape can be drawn at a hundred thousand places
  const size = (json.meshes ?? []).map((m) =>
    (m.primitives ?? []).reduce((t, p) => t + (json.accessors?.[p.attributes?.POSITION ?? -1]?.count ?? 0) + (json.accessors?.[p.indices ?? -1]?.count ?? 0), 0),
  );
  let placed = 0;
  for (const n of json.nodes ?? []) {
    const many = (n.extensions?.EXT_mesh_gpu_instancing as { attributes?: Record<string, number> } | undefined)?.attributes;
    placed += (size[n.mesh ?? -1] ?? 0) * (many ? Math.max(1, ...Object.values(many).map((i) => json.accessors?.[i]?.count ?? 1)) : 1);
  }
  if (placed > GLB_LIMITS.placed)
    throw new BuildingError(`This model asks for ${million(placed)} corners. The limit is ${million(GLB_LIMITS.placed)}. Export only the rooms you need, and try again.`);
}

/** Rejects what would hang or crash the loader, and cuts links to other files. */
function clean(json: Json, bin: Uint8Array | null, notes: string[]) {
  if (!String(json.asset?.version ?? '').startsWith('2')) throw new BuildingError('This is not a glTF 2.0 file.');
  if (json.extensionsRequired?.includes('KHR_draco_mesh_compression'))
    throw new BuildingError('The shapes in this file are packed with Draco, which is not supported. Export it again without Draco compression.');
  for (const b of json.buffers ?? [])
    if (b.uri !== undefined && !b.uri.startsWith('data:')) throw new BuildingError('This file keeps its shapes in a second file. Export the model as one GLB file.');
  measure(json, bin);
  // nothing here moves, so what only serves movement is not even read
  delete json.animations;
  delete json.skins;
  for (const n of json.nodes ?? []) {
    delete n.skin;
    delete n.weights;
  }
  for (const m of json.meshes ?? []) {
    delete m.weights;
    for (const p of m.primitives ?? []) delete p.targets;
  }
  // only one scene is shown. The loader would read all of them, and know the parts of the last one only
  const shown = json.scenes?.[json.scene ?? 0] ?? json.scenes?.[0];
  if (shown) Object.assign(json, { scenes: [shown], scene: 0 });
  const nodes = json.nodes ?? [];
  for (const x of [...nodes, ...(json.scenes ?? [])]) if (typeof x.name !== 'string') delete x.name;
  const parent = new Map<number, number>();
  nodes.forEach((n, i) => {
    for (const c of n.children ?? []) {
      if (!nodes[c] || parent.has(c)) throw damaged('its parts are not a proper tree');
      parent.set(c, i);
    }
  });
  const deep = new Map<number, number>();
  nodes.forEach((_, i) => {
    const path = new Set<number>();
    let x: number | undefined = i;
    for (; x !== undefined && !deep.has(x); x = parent.get(x)) {
      if (path.has(x)) throw damaged('its parts are not a proper tree');
      path.add(x);
    }
    let d = x === undefined ? 0 : deep.get(x)!;
    for (const k of [...path].reverse()) deep.set(k, ++d);
    if (d > GLB_LIMITS.depth) throw damaged(`its parts are nested more than ${GLB_LIMITS.depth} deep`);
  });

  const canDraw = typeof createImageBitmap === 'function' && typeof document === 'object';
  const badImage = (i: number | undefined) => {
    const img = i === undefined ? undefined : json.images?.[i];
    if (!img) return true;
    if (img.bufferView === undefined) return !img.uri?.startsWith('data:') || !small(fromDataUrl(img.uri));
    const v = json.bufferViews?.[img.bufferView];
    return !v || v.buffer !== 0 || !bin || !small(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength!));
  };
  // its size is read from its first bytes, before anything unpacks it
  const small = (b: Uint8Array) => {
    const p = pictureSize(b);
    return !!p && p.w * p.h <= GLB_LIMITS.pixels;
  };
  const bad = new Set(
    (json.textures ?? []).flatMap((t, i) => (!canDraw || t.extensions?.KHR_texture_basisu || badImage(t.extensions?.EXT_texture_webp?.source ?? t.source) ? [i] : [])),
  );
  let cut = 0;
  const walk = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (/Texture$/.test(k) && v && typeof v === 'object' && bad.has((v as { index?: number }).index ?? -1)) {
        delete (o as Record<string, unknown>)[k];
        cut++;
      } else walk(v);
    }
  };
  walk(json.materials);
  if (cut) notes.push('Some surface pictures are missing, because they are in other files, too large, or in a format that is not supported. The plain colours are shown.');
  json.extensionsRequired = json.extensionsRequired?.filter((x) => x !== 'KHR_texture_basisu');
}

function pack(json: Json, bin: Uint8Array | null): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jl = (text.length + 3) & ~3;
  const bl = bin ? (bin.length + 3) & ~3 : 0;
  const out = new Uint8Array(20 + jl + (bin ? 8 + bl : 0));
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true);
  v.setUint32(4, 2, true);
  v.setUint32(8, out.length, true);
  v.setUint32(12, jl, true);
  v.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jl);
  out.set(text, 20);
  if (bin) {
    v.setUint32(20 + jl, bl, true);
    v.setUint32(24 + jl, 0x004e4942, true);
    out.set(bin, 28 + jl);
  }
  return out.buffer;
}

const NAMELESS =
  /^(mesh|geometry|geom|object|obj|node|group|body|solid|shape|primitive|polygon|polysurface|part|default|scene|sketchup|root|rootnode|instance|component|material|layer|brep|face|<.*>)?[\s_\-.#:]*\d*$/i;
const LEVEL = /^(level|floor|storey|story|basement|ground|roof|mezzanine|penthouse|lvl)\b|^l\d{1,2}$/i;
const NOT_OWN = /from|supply|suppl|circuit|^panel$|feed|serve|room|space|level|storey|workset|phase|material|author|file|date|url|path/i;
const CLASS = new Set(['ifcclass', 'ifctype', 'ifcentity', 'class', 'category', 'type']);

/** `Mark: MSB-A` from an exporter's extras, also when it is one or two groups deep. */
function fromExtras(extras: unknown, texts: Texts, depth = 0): string | undefined {
  if (!extras || typeof extras !== 'object' || depth > 3) return undefined;
  let cls: string | undefined;
  const later: [string, unknown][] = [];
  for (const [k, v] of Object.entries(extras as Record<string, unknown>).slice(0, 400)) {
    if (v && typeof v === 'object') {
      const named = v as { name?: unknown; value?: unknown };
      if (typeof named.name === 'string' && 'value' in named) {
        if (isTagProperty(named.name)) texts.add(named.name, named.value);
      } else cls = fromExtras(v, texts, depth + 1) ?? cls;
    } else if (CLASS.has(squash(k)) && typeof v === 'string') cls = v.trim() || cls;
    else if (isTagProperty(k)) texts.add(k, v);
    else if (typeof v === 'string' && v.length <= 64 && !NOT_OWN.test(k)) later.push([k, v]);
  }
  for (const [k, v] of later) texts.add(k, v);
  return cls;
}

export async function readGltf(data: ArrayBuffer, options: LoadOptions, maxTriangles: number): Promise<{ raw: RawBuilding; extra: THREE.Mesh[] }> {
  const { signal, onProgress } = options;
  const notes: string[] = [];
  onProgress?.(0.05, 'Opening the file');
  const { json, bin } = open(data);
  try {
    clean(json, bin, notes);
  } catch (e) {
    // a list that is no list, or a text that is no text
    throw e instanceof BuildingError ? e : damaged('its description cannot be read');
  }

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => (/^(data|blob):/.test(url) ? url : 'data:,'));
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf: GLTF;
  try {
    gltf = await loader.parseAsync(pack(json, bin), '');
  } catch (e) {
    throw new BuildingError(`The GLB file could not be read: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (signal?.aborted) throw aborted(signal);
  onProgress?.(0.4, 'Reading names and tags');
  const scene = gltf.scene ?? gltf.scenes[0];
  if (!scene) throw new BuildingError('The GLB file has no scene in it.');
  const nodeOf = (o: THREE.Object3D) => json.nodes?.[(gltf.parser.associations.get(o) as { nodes?: number } | undefined)?.nodes ?? -1];

  // ---------------------------------------------------------------- units and axis
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  let lines = 0;
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    else if ((o as THREE.Line).isLine || (o as THREE.Points).isPoints) lines++;
  });
  if (!meshes.length) throw new BuildingError('The GLB file has no shapes in it.');
  if (lines) notes.push(`Left out ${count(lines, 'line drawing')}. Only surfaces are shown.`);
  const box = new THREE.Box3();
  const spans = meshes.map((m) => {
    m.geometry.computeBoundingBox();
    return box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld).getSize(new THREE.Vector3()).length();
  });
  const typical = median(spans.filter((x) => Number.isFinite(x) && x > 0));
  let scale = options.scale ?? 1;
  if (options.scale === undefined && typical > 100) {
    scale = 0.001;
    notes.push('The model seems to be drawn in millimetres, although GLB files use metres. It was made 1000 times smaller.');
  }
  const root = new THREE.Matrix4().makeScale(scale, scale, scale);
  if (options.up === 'z') root.multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));

  // ---------------------------------------------------------------- elements
  const meta: ElementMeta[] = [];
  const levels: { name: string; y: number }[] = [];
  const levelIndex = new Map<string, number>();
  const taken = new Map<string, number>();
  const ids = new Set<string>();
  const slotOf = new Map<THREE.Object3D, number>();
  const title = (o: THREE.Object3D) => (nodeOf(o)?.name ?? '').trim();
  const visit = (o: THREE.Object3D, parent: number, level: number) => {
    const node = nodeOf(o);
    const name = title(o);
    let next = parent;
    const texts = new Texts();
    texts.add('Name', NAMELESS.test(name) ? '' : name);
    const cls = o === scene ? undefined : fromExtras(node?.extras, texts);
    /** a shape without a name of its own, but with a tag that the part around it does not have */
    const tagged = () => {
      const own = texts.done();
      return own.texts.some((t, i) => isTagProperty(own.sources[i]!) && !isWeak(own.sources[i]!) && !meta[parent]?.texts.includes(t));
    };
    if (o !== scene && node && LEVEL.test(name) && !(o as THREE.Mesh).isMesh) {
      let l = levelIndex.get(name);
      if (l === undefined) {
        levelIndex.set(name, (l = levels.length));
        levels.push({ name, y: Infinity });
      }
      level = l;
    } else if (o !== scene && node && (!NAMELESS.test(name) || (parent < 0 && ((o as THREE.Mesh).isMesh || hasDirectMesh(o))) || tagged())) {
      const base = name || 'part';
      let n = (taken.get(base) ?? 0) + 1;
      let id = n > 1 ? `${base} (${n})` : base;
      while (ids.has(id)) id = `${base} (${++n})`;
      taken.set(base, n);
      ids.add(id);
      const f = new THREE.Vector3().setFromMatrixColumn(new THREE.Matrix4().multiplyMatrices(root, o.matrixWorld), 2).normalize();
      next = meta.length;
      meta.push({
        id,
        name: base,
        type: cls ?? 'Node',
        ...texts.done(),
        level,
        parent,
        ...(Math.abs(f.y) < 0.1 && f.lengthSq() > 0.5 ? { front: [f.x, 0, f.z] as [number, number, number] } : {}),
      });
    }
    slotOf.set(o, next);
    for (const c of o.children) visit(c, next, level);
  };
  visit(scene, -1, -1);

  // ---------------------------------------------------------------- shapes
  const collector = new Collector(maxTriangles);
  const textured = meshes.filter((m) => [m.material].flat().some((x) => (x as THREE.MeshStandardMaterial).map));
  const keep = new Set(textured.length <= MAX_TEXTURED ? textured : []);
  if (textured.length > MAX_TEXTURED) notes.push('The model has many surface pictures. They are replaced by plain colours, so that it stays fast.');
  const average = new Map<THREE.Texture, Rgba>();
  const world = new THREE.Matrix4();
  const one = new THREE.Matrix4();
  let turn = performance.now();
  for (let i = 0; i < meshes.length; i++) {
    if (performance.now() - turn > 40) {
      onProgress?.(0.45 + 0.45 * (i / meshes.length), `Building shapes: ${i.toLocaleString('en-US')} of ${meshes.length.toLocaleString('en-US')}`);
      await new Promise((r) => setTimeout(r, 0));
      turn = performance.now();
      if (signal?.aborted) throw aborted(signal);
    }
    const m = meshes[i]!;
    const e = slotOf.get(m) ?? -1;
    if (e < 0) continue;
    const pos = m.geometry.getAttribute('position');
    if (!pos) continue;
    const verts = plain(pos);
    const nrm = m.geometry.getAttribute('normal');
    const normals = nrm ? plain(nrm) : undefined;
    const index = m.geometry.getIndex()?.array ?? Uint32Array.from({ length: pos.count }, (_, k) => k);
    const rgba = colourOf(m, average);
    const n = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1;
    for (let k = 0; k < n; k++) {
      world.multiplyMatrices(root, m.matrixWorld);
      if ((m as THREE.InstancedMesh).isInstancedMesh) {
        (m as THREE.InstancedMesh).getMatrixAt(k, one);
        world.multiply(one);
      }
      collector.add(e, verts, 3, index, world.elements, keep.has(m) ? ELSEWHERE : rgba, normals);
    }
  }
  onProgress?.(0.92, 'Putting the building together');
  const merged = collector.finish(meta);
  if (!merged.elements.length) throw new BuildingError('The GLB file has no shapes that can be drawn.');
  // shapes that keep their picture are drawn on their own
  const place = new Map(merged.elements.map((e, i) => [e.id, i]));
  const extra: THREE.Mesh[] = [];
  const move = new THREE.Matrix4().makeTranslation(-merged.offset[0], -merged.offset[1], -merged.offset[2]);
  for (const m of keep) {
    const slot = slotOf.get(m)!;
    const e = place.get(meta[slot]?.id ?? '');
    if (e === undefined || collector.isBoxed(slot)) {
      m.geometry.dispose();
      continue;
    }
    m.matrixWorld.premultiply(root).premultiply(move);
    m.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    m.matrix.copy(m.matrixWorld);
    m.matrixAutoUpdate = false;
    m.removeFromParent();
    // its parts are packed, or stand here on their own
    m.clear();
    m.userData = { element: e };
    extra.push(m);
  }
  for (const m of meshes) if (!keep.has(m)) m.geometry.dispose();
  for (const e of merged.elements) if (e.level >= 0) levels[e.level]!.y = Math.min(levels[e.level]!.y, e.center[1] - e.size[1] / 2);
  const order = levels.map((l, i) => ({ l, i })).sort((a, b) => a.l.y - b.l.y);
  const rank = new Map(order.map((o, i) => [o.i, i]));
  for (const x of [...merged.elements, ...merged.meshes]) if (x.level >= 0) x.level = rank.get(x.level)!;
  if (!merged.elements.some((e) => e.texts.length)) notes.push('No part of this file has a name, so equipment cannot be matched by tag. Export it again with names, or use IFC.');
  return {
    raw: {
      ...merged,
      notes: [...notes, ...merged.notes],
      name: json.scenes?.[0]?.name ?? '',
      levels: order.map((o) => ({ name: o.l.name, y: Number.isFinite(o.l.y) ? o.l.y : 0 })),
    },
    extra,
  };
}

function hasDirectMesh(o: THREE.Object3D) {
  return o.children.some((c) => (c as THREE.Mesh).isMesh);
}

function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): ArrayLike<number> {
  if (!('isInterleavedBufferAttribute' in a) && a.array instanceof Float32Array && a.itemSize === 3) return a.array;
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) {
    out[i * 3] = a.getX(i);
    out[i * 3 + 1] = a.getY(i);
    out[i * 3 + 2] = a.getZ(i);
  }
  return out;
}

function colourOf(m: THREE.Mesh, average: Map<THREE.Texture, Rgba>): Rgba {
  const mat = [m.material].flat()[0] as THREE.MeshStandardMaterial | undefined;
  let c: [number, number, number] = mat?.color ? [mat.color.r, mat.color.g, mat.color.b] : [0.55, 0.56, 0.57];
  const vc = m.geometry.getAttribute('color');
  if (vc && mat?.vertexColors) {
    const sum = [0, 0, 0];
    const step = Math.max(1, Math.floor(vc.count / 500));
    let n = 0;
    for (let i = 0; i < vc.count; i += step, n++) {
      sum[0]! += vc.getX(i);
      sum[1]! += vc.getY(i);
      sum[2]! += vc.getZ(i);
    }
    if (n) c = [c[0] * (sum[0]! / n), c[1] * (sum[1]! / n), c[2] * (sum[2]! / n)];
  }
  if (mat?.map) {
    const t = averageOf(mat.map, average);
    c = [c[0] * t[0], c[1] * t[1], c[2] * t[2]];
  }
  // a pure metal is black without a reflection to show, so it is drawn as a light painted surface
  const alpha = mat?.transparent ? Math.max(0.12, mat.opacity) : 1;
  return [c[0], c[1], c[2], alpha];
}

function averageOf(t: THREE.Texture, cache: Map<THREE.Texture, Rgba>): Rgba {
  const have = cache.get(t);
  if (have) return have;
  let out: Rgba = [1, 1, 1, 1];
  const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (g && t.image) {
    g.drawImage(t.image as CanvasImageSource, 0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    const k = new THREE.Color().setRGB(r! / 255, gg! / 255, b! / 255, THREE.SRGBColorSpace);
    out = [k.r, k.g, k.b, 1];
  }
  cache.set(t, out);
  return out;
}
