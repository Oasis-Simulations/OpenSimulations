/**
 * Makes geometry and textures small for a file: whole numbers in place of floats
 * (KHR_mesh_quantization, which viewers have read for years), no double points, one copy of equal
 * shapes, and JPEG for tiled surfaces.
 */
import * as THREE from 'three';

/** A shape in whole numbers. The real points are `center + scale * point`. */
export interface Compact {
  geometry: THREE.BufferGeometry;
  center: THREE.Vector3;
  scale: number;
}
export interface Stretch {
  start: number;
  count: number;
}
const S16 = 32767;
const S8 = 127;

/**
 * `seen` holds the shapes made so far, by their content; `mapped` is false for a finish without
 * pictures. `tile`: a surface of the building repeats every so many metres, whatever its own coordinates say.
 * `part`: only this stretch of the triangles, for a mesh with several finishes.
 */
export function compact(g: THREE.BufferGeometry, mapped: boolean, seen: Map<string, Compact>, tile = 0, part?: Stretch): Compact {
  const pos = g.attributes.position!;
  const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  const center = box.getCenter(new THREE.Vector3());
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  // the same scale on all axes, or the normals would turn
  const scale = Math.max(half.x, half.y, half.z, 1e-6);
  const nor = g.attributes.normal;
  const uv = !mapped ? undefined : tile && nor ? tiled(pos, nor, tile) : g.attributes.uv;
  const col = g.attributes.color;
  let [low, high] = [0, 0];
  if (uv)
    for (let i = 0; i < uv.count; i++) {
      low = Math.min(low, uv.getX(i), uv.getY(i));
      high = Math.max(high, uv.getX(i), uv.getY(i));
    }
  // a picture that repeats runs past 1 and needs real numbers
  const flat = low >= 0 && high <= 1;
  const n = pos.count;
  const src = g.index;
  const start = Math.max(g.drawRange.start, part?.start ?? 0);
  const end = Math.min(g.drawRange.start + g.drawRange.count, part ? part.start + part.count : Infinity, src?.count ?? n);
  const used = part && new Set(Array.from({ length: Math.max(0, end - start) }, (_, i) => (src ? src.getX(start + i) : start + i)));
  const P = new Int16Array(n * 3);
  const N = new Int8Array(n * 3);
  const U = uv ? (flat ? new Uint16Array(n * 2) : new Float32Array(n * 2)) : null;
  const C = col ? new Uint8Array(n * 3) : null;
  const to = new Uint32Array(n);
  const known = new Map<string, number>();
  const v = new THREE.Vector3();
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (used && !used.has(i)) continue;
    const at = m * 3;
    v.fromBufferAttribute(pos, i).sub(center).divideScalar(scale);
    P.set([Math.round(v.x * S16), Math.round(v.y * S16), Math.round(v.z * S16)], at);
    if (nor) {
      v.fromBufferAttribute(nor, i).normalize();
      N.set([Math.round(v.x * S8), Math.round(v.y * S8), Math.round(v.z * S8)], at);
    }
    if (U && uv) {
      const k = flat ? 65535 : 1;
      U.set(flat ? [Math.round(uv.getX(i) * k), Math.round(uv.getY(i) * k)] : [uv.getX(i), uv.getY(i)], m * 2);
    }
    if (C && col)
      C.set(
        [col.getX(i), col.getY(i), col.getZ(i)].map((q) => Math.round(Math.min(1, q) * 255)),
        at,
      );
    const key = `${P[at]},${P[at + 1]},${P[at + 2]},${N[at]},${N[at + 1]},${N[at + 2]},${U ? `${U[m * 2]},${U[m * 2 + 1]}` : ''},${C ? `${C[at]},${C[at + 1]},${C[at + 2]}` : ''}`;
    const old = known.get(key);
    if (old !== undefined) to[i] = old;
    else {
      known.set(key, m);
      to[i] = m;
      m++;
    }
  }
  const tris: number[] = [];
  for (let i = start; i + 2 < end; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => to[src ? src.getX(i + k) : i + k]!) as [number, number, number];
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  const index = m > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  const parts: ArrayBufferView[] = [P.subarray(0, m * 3), N.subarray(0, m * 3), index];
  if (U) parts.push(U.subarray(0, m * 2));
  if (C) parts.push(C.subarray(0, m * 3));
  const size = Math.fround(scale);
  const key = `${m}|${size}|${!!nor}|${parts.map(digest).join('|')}`;
  const twin = seen.get(key);
  if (twin) return { geometry: twin.geometry, center, scale: size };
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P.slice(0, m * 3), 3, true));
  if (nor) out.setAttribute('normal', new THREE.BufferAttribute(N.slice(0, m * 3), 3, true));
  if (U) out.setAttribute('uv', new THREE.BufferAttribute(U.slice(0, m * 2), 2, flat));
  if (C) out.setAttribute('color', new THREE.BufferAttribute(C.slice(0, m * 3), 3, true));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  const made = { geometry: out, center, scale: size };
  seen.set(key, made);
  return made;
}

/** World coordinates on the face's main axis, as the shader of these surfaces takes them. */
function tiled(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, nor: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, tile: number): THREE.BufferAttribute {
  const out = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
    const [u, v] = y > Math.max(x, z) ? [pos.getX(i), pos.getZ(i)] : x > z ? [pos.getZ(i), pos.getY(i)] : [pos.getX(i), pos.getY(i)];
    out.setXY(i, u / tile, v / tile);
  }
  return out;
}

/** Two sums over all bytes (FNV-1a and a multiply-add), together long enough for a few thousand shapes. */
function digest(a: ArrayBufferView): string {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let h = 0x811c9dc5;
  let k = 0x1505;
  for (let i = 0; i < b.length; i++) {
    h = Math.imul(h ^ b[i]!, 0x01000193);
    k = (Math.imul(k, 31) + b[i]!) | 0;
  }
  return `${b.length}.${(h >>> 0).toString(36)}.${(k >>> 0).toString(36)}`;
}

const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap'] as const;
type Slot = (typeof SLOTS)[number];
export const picturesOf = (m: THREE.Material): THREE.Texture[] => SLOTS.map((k) => (m as Partial<Record<Slot, THREE.Texture | null>>)[k]).filter((t) => !!t);

/**
 * A file knows no picture of holes by itself: they go into the alpha of the picture for the colour. Such a
 * picture has one set of coordinates, so a colour that repeats in another way than the holes gives way to them. `made` keeps the pictures, so that equal finishes share one.
 */
export function withHoles(m: THREE.MeshStandardMaterial, made: Map<string, THREE.Texture['source']>): THREE.Texture | null {
  const holes = m.alphaMap;
  const image = holes?.image as (CanvasImageSource & { width: number; height: number }) | null | undefined;
  // without blending or a limit the holes do not show in the room either; and numbers alone cannot be drawn
  if (!holes || !(m.transparent || m.alphaTest > 0) || !image?.width || 'data' in image) return null;
  const map = m.userData.calm ? null : m.map;
  map?.updateMatrix();
  holes.updateMatrix();
  const same = !!map?.image && !('data' in (map.image as object)) && map.channel === holes.channel && map.flipY === holes.flipY && map.matrix.equals(holes.matrix);
  const t = holes.clone();
  t.format = THREE.RGBAFormat;
  t.colorSpace = THREE.SRGBColorSpace;
  const key = `${holes.source.uuid}|${same && map.source.uuid}`;
  const had = made.get(key);
  if (had) {
    t.source = had;
    return t;
  }
  const { width, height } = same ? (map.image as { width: number; height: number }) : image;
  const draw = (from: CanvasImageSource) => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [width, height];
    const g = c.getContext('2d')!;
    g.drawImage(from, 0, 0, width, height);
    return { c, g, px: g.getImageData(0, 0, width, height) };
  };
  const mask = draw(image).px.data;
  const { c, g, px } = draw(same ? (map.image as CanvasImageSource) : image);
  for (let i = 0; i < px.data.length; i += 4) {
    if (!same) px.data.fill(255, i, i + 4);
    // the green of the mask counts, as in the room
    px.data[i + 3] = (px.data[i + 3]! * mask[i + 1]!) / 255;
  }
  g.putImageData(px, 0, 0);
  t.source = new THREE.Source(c);
  made.set(key, t.source);
  return t;
}

/**
 * Tiled surfaces go into the file as JPEG, sheets of labels stay PNG: a letter needs its sharp edge.
 * Returns a function that puts the textures back.
 */
export function tilesAsJpeg(materials: Iterable<THREE.Material>): () => void {
  const clear = new Set<THREE.Texture>();
  const all = new Set<THREE.Texture>();
  for (const m of materials)
    for (const t of picturesOf(m)) {
      all.add(t);
      if (m.transparent || m.alphaTest > 0) clear.add(t);
    }
  const changed = [...all].filter((t) => !clear.has(t) && t.wrapS === THREE.RepeatWrapping && t.wrapT === THREE.RepeatWrapping && t.userData.mimeType === undefined);
  for (const t of changed) t.userData.mimeType = 'image/jpeg';
  return () => changed.forEach((t) => delete t.userData.mimeType);
}
