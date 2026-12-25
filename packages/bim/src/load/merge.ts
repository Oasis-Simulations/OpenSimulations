/**
 * Collects the shapes of a building element by element and packs them into a few large buffers:
 * one opaque and one see-through mesh per level, with the colour on each vertex. No DOM and no
 * three.js, so the same code runs in a worker, in the page and in Node.
 */
import type { V3 } from '@openline3d/core';

export interface ElementMeta {
  id: string;
  name: string;
  type: string;
  texts: string[];
  sources: string[];
  level: number;
  parent: number;
  front?: V3;
  frontKnown?: boolean;
}

/** Linear colour and opacity, 0..1. */
export type Rgba = readonly [number, number, number, number];
/** For a shape that is drawn elsewhere: its box and its triangles count, and it is not packed. No real surface has this opacity. */
export const ELSEWHERE: Rgba = [0, 0, 0, 0];

interface Chunk {
  element: number;
  rgba: Rgba;
  /** relative to the element's own origin, so far coordinates do not lose precision */
  pos: Float32Array;
  nrm: Int8Array;
  idx: Uint32Array;
}

interface Box {
  origin: V3;
  min: V3;
  max: V3;
  /** sum over the upright faces of area times (cos 4a, sin 4a): the way the element's walls run */
  c4: number;
  s4: number;
  area: number;
}

export interface MergedMesh {
  level: number;
  clear: boolean;
  position: Float32Array;
  normal: Int8Array;
  color: Uint16Array;
  index: Uint32Array;
  /** element, first index, index count: three numbers per run */
  runs: Uint32Array;
}

export interface MergedElement extends ElementMeta {
  center: V3;
  size: V3;
  turned?: { center: V3; size: V3; rotY: number };
}

export interface Merged {
  meshes: MergedMesh[];
  elements: MergedElement[];
  min: V3;
  max: V3;
  offset: V3;
  triangles: number;
  notes: string[];
}

/** Further out than this from the rest of the model, an element is a stray one. */
const STRAY = 2000;
/** The model is moved when its middle is further out than this. */
const FAR = 200;
const MAX_INDEX = 6_000_000;

/** A shape without normals has flat faces: that is the glTF rule. Every triangle then needs corners of its own. */
function facets(from: Float32Array, index: Uint32Array): { pos: Float32Array; nrm: Int8Array; idx: Uint32Array } {
  const pos = new Float32Array(index.length * 3);
  const nrm = new Int8Array(index.length * 4);
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 9; k++) pos[i * 3 + k] = from[index[i + Math.floor(k / 3)]! * 3 + (k % 3)]!;
    const at = (k: number) => pos[i * 3 + k]!;
    const [ax, ay, az] = [at(3) - at(0), at(4) - at(1), at(5) - at(2)];
    const [bx, by, bz] = [at(6) - at(0), at(7) - at(1), at(8) - at(2)];
    for (let k = 0; k < 3; k++) put(nrm, i + k, ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
  }
  return { pos, nrm, idx: index.map((_, i) => i) };
}

export class Collector {
  private chunks: Chunk[] = [];
  private boxes = new Map<number, Box>();
  private boxed = new Set<number>();
  triangles = 0;

  constructor(private maxTriangles: number) {}

  /**
   * Add one shape. `verts` holds x, y, z and the normal for each vertex; `m` is a column-major
   * 4 x 4 matrix to metres, +y up.
   */
  add(element: number, verts: ArrayLike<number>, stride: 3 | 6, index: ArrayLike<number>, m: ArrayLike<number>, rgba: Rgba, normals?: ArrayLike<number>) {
    const n = Math.floor(verts.length / stride);
    const count = index.length - (index.length % 3);
    if (!n || !count) return;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(m[i]!)) return;
    let box = this.boxes.get(element);
    if (!box) {
      const v0 = [verts[0]!, verts[1]!, verts[2]!] as const;
      const o = apply(m, v0[0], v0[1], v0[2]);
      if (!o.every(Number.isFinite)) return;
      box = { origin: o, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], c4: 0, s4: 0, area: 0 };
    }
    const [ox, oy, oz] = box.origin;
    const pos = new Float32Array(n * 3);
    const min: V3 = [...box.min];
    const max: V3 = [...box.max];
    for (let i = 0; i < n; i++) {
      const x = verts[i * stride]!;
      const y = verts[i * stride + 1]!;
      const z = verts[i * stride + 2]!;
      const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      if (!(Number.isFinite(wx) && Number.isFinite(wy) && Number.isFinite(wz))) return;
      pos[i * 3] = wx - ox;
      pos[i * 3 + 1] = wy - oy;
      pos[i * 3 + 2] = wz - oz;
      if (wx < min[0]) min[0] = wx;
      if (wy < min[1]) min[1] = wy;
      if (wz < min[2]) min[2] = wz;
      if (wx > max[0]) max[0] = wx;
      if (wy > max[1]) max[1] = wy;
      if (wz > max[2]) max[2] = wz;
    }
    // only a shape that is whole says how large its element is
    Object.assign(box, { min, max });
    this.boxes.set(element, box);

    // a mirrored placement turns every triangle inside out
    const det = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i += 3) {
      const a = index[i]!;
      const b = index[i + 1]!;
      const c = index[i + 2]!;
      if (a >= n || b >= n || c >= n) continue;
      idx[i] = a;
      idx[i + 1] = det < 0 ? c : b;
      idx[i + 2] = det < 0 ? b : c;
      const ax = pos[a * 3]!;
      const az = pos[a * 3 + 2]!;
      const ay = pos[a * 3 + 1]!;
      const e1x = pos[b * 3]! - ax;
      const e1y = pos[b * 3 + 1]! - ay;
      const e1z = pos[b * 3 + 2]! - az;
      const e2x = pos[c * 3]! - ax;
      const e2y = pos[c * 3 + 1]! - ay;
      const e2z = pos[c * 3 + 2]! - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const flat = Math.hypot(nx, nz);
      if (flat > Math.abs(ny) * 4) {
        const a4 = 4 * Math.atan2(nx, nz);
        box.c4 += flat * Math.cos(a4);
        box.s4 += flat * Math.sin(a4);
        box.area += flat;
      }
    }
    this.triangles += count / 3;
    if (this.triangles > this.maxTriangles) {
      this.boxed.add(element);
      return;
    }
    if (stride === 6 || normals) this.chunks.push({ element, rgba, pos, nrm: this.normals(verts, stride, n, m, det < 0 ? -1 : 1, normals), idx });
    else this.chunks.push({ element, rgba, ...facets(pos, idx) });
  }

  private normals(verts: ArrayLike<number>, stride: number, n: number, m: ArrayLike<number>, side: 1 | -1, given?: ArrayLike<number>) {
    const out = new Int8Array(n * 4);
    // cofactors carry a normal through a matrix with unequal scales, and turn it inside out in a mirrored one
    const c = [
      m[5]! * m[10]! - m[6]! * m[9]!,
      m[6]! * m[8]! - m[4]! * m[10]!,
      m[4]! * m[9]! - m[5]! * m[8]!,
      m[9]! * m[2]! - m[1]! * m[10]!,
      m[0]! * m[10]! - m[8]! * m[2]!,
      m[8]! * m[1]! - m[0]! * m[9]!,
      m[1]! * m[6]! - m[2]! * m[5]!,
      m[2]! * m[4]! - m[0]! * m[6]!,
      m[0]! * m[5]! - m[1]! * m[4]!,
    ].map((v) => v * side) as [number, number, number, number, number, number, number, number, number];
    for (let i = 0; i < n; i++) {
      const x = given ? given[i * 3]! : verts[i * stride + 3]!;
      const y = given ? given[i * 3 + 1]! : verts[i * stride + 4]!;
      const z = given ? given[i * 3 + 2]! : verts[i * stride + 5]!;
      put(out, i, c[0] * x + c[3] * y + c[6] * z, c[1] * x + c[4] * y + c[7] * z, c[2] * x + c[5] * y + c[8] * z);
    }
    return out;
  }

  has(element: number) {
    return this.boxes.has(element);
  }
  /** The element is drawn as a plain box, because the model is too large. */
  isBoxed(element: number) {
    return this.boxed.has(element);
  }

  /** Pack everything. The collector is empty afterwards. */
  finish(meta: ElementMeta[]): Merged {
    const notes: string[] = [];
    // an element without a shape of its own takes the box of its parts
    const boxOf = new Map(this.boxes);
    const order = [...this.boxes.keys()];
    for (const child of order) {
      const seen = new Set<number>([child]);
      for (let p = meta[child]!.parent; p >= 0 && !seen.has(p); p = meta[p]!.parent) {
        seen.add(p);
        if (this.boxes.has(p)) continue;
        const b = this.boxes.get(child)!;
        const have = boxOf.get(p);
        if (!have) boxOf.set(p, { ...b, min: [...b.min], max: [...b.max] });
        else {
          for (let k = 0; k < 3; k++) {
            have.min[k] = Math.min(have.min[k]!, b.min[k]!);
            have.max[k] = Math.max(have.max[k]!, b.max[k]!);
          }
          have.c4 += b.c4;
          have.s4 += b.s4;
          have.area += b.area;
        }
      }
    }
    const live = [...boxOf.keys()].sort((a, b) => a - b);
    const mid = (k: number) => median(live.map((i) => (boxOf.get(i)!.min[k]! + boxOf.get(i)!.max[k]!) / 2));
    const m: V3 = [mid(0), mid(1), mid(2)];
    const stray = new Set(
      live.filter((i) => {
        const b = boxOf.get(i)!;
        return [0, 1, 2].some((k) => Math.abs((b.min[k]! + b.max[k]!) / 2 - m[k]!) > STRAY);
      }),
    );
    if (stray.size) {
      const names = [...stray].slice(0, 3).map((i) => meta[i]!.name || meta[i]!.type);
      notes.push(`Left out ${count(stray.size, 'element')} more than 2 km away from the rest of the model (${names.join(', ')}${stray.size > 3 ? ' and others' : ''}).`);
    }

    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (const i of live) {
      if (stray.has(i)) continue;
      const b = boxOf.get(i)!;
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, b.min[k]!);
        max[k] = Math.max(max[k]!, b.max[k]!);
      }
    }
    const offset: V3 = [0, 0, 0];
    if (min[0] <= max[0]) {
      const cx = (min[0] + max[0]) / 2;
      const cz = (min[2] + max[2]) / 2;
      if (Math.abs(cx) > FAR || Math.abs(cz) > FAR) {
        offset[0] = Math.round(cx);
        offset[2] = Math.round(cz);
      }
      if (min[1] > FAR / 2 || max[1] < -FAR / 2) offset[1] = Math.round(min[1]);
      if (offset.some((v) => v !== 0))
        notes.push(`The file places the building far from its origin. It was moved by ${offset.map((v) => fix(-v)).join(', ')} m (x, up, z) so that it can be drawn accurately.`);
    }
    for (let k = 0; k < 3; k++) {
      min[k]! -= offset[k]!;
      max[k]! -= offset[k]!;
    }

    // renumber: only elements that can be seen are reported
    const renumber = new Map<number, number>();
    for (const i of live) if (!stray.has(i)) renumber.set(i, renumber.size);
    const elements: MergedElement[] = [];
    for (const i of renumber.keys()) {
      const b = boxOf.get(i)!;
      let parent = meta[i]!.parent;
      const seen = new Set<number>();
      while (parent >= 0 && !renumber.has(parent) && !seen.has(parent)) {
        seen.add(parent);
        parent = meta[parent]!.parent;
      }
      elements.push({
        ...meta[i]!,
        parent: renumber.get(parent) ?? -1,
        center: [0, 1, 2].map((k) => (b.min[k]! + b.max[k]!) / 2 - offset[k]!) as V3,
        size: [0, 1, 2].map((k) => b.max[k]! - b.min[k]!) as V3,
      });
    }

    this.turn(meta, renumber, boxOf, elements, offset);

    if (this.boxed.size) {
      this.chunks = this.chunks.filter((c) => !this.boxed.has(c.element));
      for (const i of this.boxed) this.chunks.push(cube(i, this.boxes.get(i)!));
    }
    if (this.boxed.size)
      notes.push(`The model is very large. ${count(this.boxed.size, 'element')} ${this.boxed.size === 1 ? 'is drawn as a plain box' : 'are drawn as plain boxes'}.`);

    const groups = new Map<string, Chunk[][]>();
    const sizeOf = new Map<Chunk[], number>();
    let triangles = 0;
    for (const c of this.chunks) {
      if (!renumber.has(c.element)) continue;
      triangles += c.idx.length / 3;
      if (c.rgba[3] === ELSEWHERE[3]) continue;
      const key = `${String(meta[c.element]!.level + 1).padStart(6, '0')}|${c.rgba[3] < 0.99 ? 1 : 0}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = [[]]));
      let last = g[g.length - 1]!;
      if ((sizeOf.get(last) ?? 0) + c.idx.length > MAX_INDEX && last.length) g.push((last = []));
      last.push(c);
      sizeOf.set(last, (sizeOf.get(last) ?? 0) + c.idx.length);
    }
    this.chunks = [];
    const meshes: MergedMesh[] = [];
    for (const key of [...groups.keys()].sort())
      for (const list of groups.get(key)!) {
        list.sort((a, b) => a.element - b.element);
        const nv = list.reduce((s, c) => s + c.pos.length / 3, 0);
        const ni = list.reduce((s, c) => s + c.idx.length, 0);
        const mesh: MergedMesh = {
          level: Number(key.split('|')[0]) - 1,
          clear: key.endsWith('1'),
          position: new Float32Array(nv * 3),
          normal: new Int8Array(nv * 4),
          color: new Uint16Array(nv * 4),
          index: new Uint32Array(ni),
          runs: new Uint32Array(0),
        };
        const runs: number[] = [];
        let v = 0;
        let i = 0;
        for (const c of list) {
          const o = this.boxes.get(c.element)!.origin;
          const d = [o[0] - offset[0], o[1] - offset[1], o[2] - offset[2]] as const;
          const cv = c.pos.length / 3;
          const rgba = c.rgba.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 65535)) as [number, number, number, number];
          for (let k = 0; k < cv; k++) {
            mesh.position[(v + k) * 3] = c.pos[k * 3]! + d[0];
            mesh.position[(v + k) * 3 + 1] = c.pos[k * 3 + 1]! + d[1];
            mesh.position[(v + k) * 3 + 2] = c.pos[k * 3 + 2]! + d[2];
            for (let j = 0; j < 4; j++) mesh.color[(v + k) * 4 + j] = rgba[j]!;
          }
          mesh.normal.set(c.nrm, v * 4);
          for (let k = 0; k < c.idx.length; k++) mesh.index[i + k] = c.idx[k]! + v;
          const e = renumber.get(c.element)!;
          if (runs.length && runs[runs.length - 3] === e) runs[runs.length - 1]! += c.idx.length;
          else runs.push(e, i, c.idx.length);
          v += cv;
          i += c.idx.length;
        }
        mesh.runs = new Uint32Array(runs);
        meshes.push(mesh);
      }
    this.boxes.clear();
    return { meshes, elements, min, max, offset, triangles, notes };
  }

  /** Give elements that stand at an angle a box of their own. */
  private turn(meta: ElementMeta[], renumber: Map<number, number>, boxOf: Map<number, Box>, elements: MergedElement[], offset: V3) {
    const angle = new Map<number, number>();
    for (const i of renumber.keys()) {
      const b = boxOf.get(i)!;
      if (b.area <= 0 || Math.hypot(b.c4, b.s4) < 0.6 * b.area) continue;
      const a = Math.atan2(b.s4, b.c4) / 4;
      if (Math.abs(a) > 0.01) angle.set(i, a);
    }
    if (!angle.size) return;
    const ext = new Map<number, [number, number, number, number]>();
    for (const c of this.chunks) {
      const o = this.boxes.get(c.element)!.origin;
      // the element itself, and any parent that has no shape of its own
      for (let e = c.element, guard = 0; e >= 0 && guard < 16; guard++) {
        const a = angle.get(e);
        if (a !== undefined) {
          const [ca, sa] = [Math.cos(a), Math.sin(a)];
          let x = ext.get(e);
          if (!x) ext.set(e, (x = [Infinity, -Infinity, Infinity, -Infinity]));
          for (let k = 0; k < c.pos.length; k += 3) {
            const wx = c.pos[k]! + o[0] - offset[0];
            const wz = c.pos[k + 2]! + o[2] - offset[2];
            const u = wx * ca - wz * sa;
            const w = wx * sa + wz * ca;
            if (u < x[0]) x[0] = u;
            if (u > x[1]) x[1] = u;
            if (w < x[2]) x[2] = w;
            if (w > x[3]) x[3] = w;
          }
        }
        e = meta[e]!.parent;
        if (e >= 0 && this.boxes.has(e)) break;
      }
    }
    for (const [i, a] of angle) {
      const x = ext.get(i);
      if (!x) continue;
      const el = elements[renumber.get(i)!]!;
      const u = (x[0] + x[1]) / 2;
      const w = (x[2] + x[3]) / 2;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      el.turned = { center: [u * ca + w * sa, el.center[1], -u * sa + w * ca], size: [x[1] - x[0], el.size[1], x[3] - x[2]], rotY: a };
    }
  }
}

export const count = (n: number, what: string) => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;
const fix = (v: number) => (v === 0 ? 0 : v).toLocaleString('en-US');

function apply(m: ArrayLike<number>, x: number, y: number, z: number): V3 {
  return [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
}
function put(out: Int8Array, i: number, x: number, y: number, z: number) {
  const l = Math.hypot(x, y, z) || 1;
  out[i * 4] = Math.round((x / l) * 127);
  out[i * 4 + 1] = Math.round((y / l) * 127);
  out[i * 4 + 2] = Math.round((z / l) * 127);
}
export function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
function cube(element: number, b: Box): Chunk {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (const axis of [0, 1, 2])
    for (const side of [0, 1]) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const at = pos.length / 3;
      for (const [p, q] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ] as const) {
        const c = [0, 0, 0];
        c[axis] = side ? b.max[axis]! : b.min[axis]!;
        c[u] = p ? b.max[u]! : b.min[u]!;
        c[v] = q ? b.max[v]! : b.min[v]!;
        pos.push(c[0]! - b.origin[0], c[1]! - b.origin[1], c[2]! - b.origin[2]);
        const n = [0, 0, 0, 0];
        n[axis] = side ? 127 : -127;
        nrm.push(...n);
      }
      idx.push(...(side ? [at, at + 1, at + 2, at, at + 2, at + 3] : [at, at + 2, at + 1, at, at + 3, at + 2]));
    }
  return { element, rgba: [0.5, 0.52, 0.54, 1], pos: new Float32Array(pos), nrm: new Int8Array(nrm), idx: new Uint32Array(idx) };
}
