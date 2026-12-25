// Static batching for equipment shells. A model adds its fixed parts (boxes, bevelled panels,
// cylinders, label planes) to a Batch; build() merges them into one geometry per material.
// One cabinet then costs a handful of draw calls instead of dozens. Batches are built once per
// model variant and shared by every placed copy (never dispose the result).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bevel } from './bevel';

export type V3 = [number, number, number];

export interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** cast shadows (large parts only) */
  shadow: boolean;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const geoCache = new Map<string, THREE.BufferGeometry>();
function cachedGeo(key: string, make: () => THREE.BufferGeometry) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export function matrixOf(pos: V3 = [0, 0, 0], rot?: V3, scale?: V3): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  if (rot) q.setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.compose(new THREE.Vector3(...pos), q, scale ? new THREE.Vector3(...scale) : new THREE.Vector3(1, 1, 1));
  return m;
}

export class Batch {
  private lists = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; shadow: boolean }>();
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  private get top() {
    return this.stack[this.stack.length - 1];
  }

  /** Enter a local frame (position, rotation). Pair with pop(). */
  push(pos: V3, rot?: V3) {
    this.stack.push(this.top.clone().multiply(matrixOf(pos, rot)));
    return this;
  }
  pop() {
    if (this.stack.length > 1) this.stack.pop();
    return this;
  }

  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], rot?: V3, scale?: V3, shadow = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', geo.getAttribute('position').clone());
    g.setAttribute('normal', geo.getAttribute('normal').clone());
    const uv = geo.getAttribute('uv');
    if (uv) g.setAttribute('uv', uv.clone());
    else g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute('position').count * 2), 2));
    if (geo.index) g.setIndex(geo.index.clone());
    else {
      const n = geo.getAttribute('position').count;
      g.setIndex(Array.from({ length: n }, (_, i) => i));
    }
    g.applyMatrix4(this.top.clone().multiply(matrixOf(pos, rot, scale)));
    let l = this.lists.get(mat);
    if (!l) {
      l = { geos: [], shadow: false };
      this.lists.set(mat, l);
    }
    l.geos.push(g);
    if (shadow) l.shadow = true;
    return this;
  }

  box(mat: THREE.Material, w: number, h: number, d: number, pos: V3, rot?: V3, shadow = false) {
    return this.add(unitBox, mat, pos, rot, [w, h, d], shadow);
  }
  bevel(mat: THREE.Material, w: number, h: number, d: number, r: number, pos: V3, rot?: V3, shadow = false) {
    return this.add(bevel(w, h, d, r), mat, pos, rot, undefined, shadow);
  }
  cyl(mat: THREE.Material, rTop: number, rBot: number, h: number, seg: number, pos: V3, rot?: V3, open = false) {
    const g = cachedGeo(`cyl|${rTop}|${rBot}|${h}|${seg}|${open}`, () => new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open));
    return this.add(g, mat, pos, rot);
  }
  /** A cylinder whose axis runs along local +Z (knobs, buttons, lenses facing the front). */
  disc(mat: THREE.Material, r: number, depth: number, seg: number, pos: V3) {
    return this.cyl(mat, r, r, depth, seg, pos, [Math.PI / 2, 0, 0]);
  }
  plane(mat: THREE.Material, w: number, h: number, pos: V3, rot?: V3) {
    const g = cachedGeo('plane', () => new THREE.PlaneGeometry(1, 1));
    return this.add(g, mat, pos, rot, [w, h, 1]);
  }
  circle(mat: THREE.Material, r: number, seg: number, pos: V3, rot?: V3) {
    const g = cachedGeo(`circle|${seg}`, () => new THREE.CircleGeometry(1, seg));
    return this.add(g, mat, pos, rot, [r, r, 1]);
  }
  ring(mat: THREE.Material, ri: number, ro: number, seg: number, pos: V3, rot?: V3) {
    const g = cachedGeo(`ring|${ri}|${ro}|${seg}`, () => new THREE.RingGeometry(ri, ro, seg));
    return this.add(g, mat, pos, rot);
  }
  torus(mat: THREE.Material, r: number, tube: number, pos: V3, rot?: V3, arc = Math.PI * 2) {
    const g = cachedGeo(`torus|${r}|${tube}|${arc}`, () => new THREE.TorusGeometry(r, tube, 8, 24, arc));
    return this.add(g, mat, pos, rot);
  }

  build(): Part[] {
    const out: Part[] = [];
    for (const [material, l] of this.lists) {
      const geometry = l.geos.length === 1 ? l.geos[0] : mergeGeometries(l.geos, false);
      if (!geometry) continue;
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      out.push({ geometry, material, shadow: l.shadow });
      if (l.geos.length > 1) l.geos.forEach((g) => g.dispose());
    }
    return out;
  }
}

const builtCache = new Map<string, Part[]>();
/** Build a batch once per key and share it. */
export function built(key: string, make: (b: Batch) => void): Part[] {
  let p = builtCache.get(key);
  if (!p) {
    const b = new Batch();
    make(b);
    p = b.build();
    builtCache.set(key, p);
  }
  return p;
}
