/** Merges the fixed parts of the building into one mesh per material. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { V3 } from '@openline3d/core';
import type { Of } from '../space/holds';
import type { Gone } from './gone';

/** Ties a part to a wall, so it goes down with it when the wall is cut away. */
export interface OnWall {
  wall: number;
  /** lowest and highest point of the part */
  base: number;
  top: number;
}
export interface Built {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitPlane = new THREE.PlaneGeometry(1, 1);
const cylinders = new Map<number, THREE.CylinderGeometry>();

export class RoomBatch {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private on: OnWall | null = null;
  private lampY = 0;
  private needs: readonly [number, number] = [-1, -1];

  /** `gone`: the parts of this batch may belong to units, see gone.ts */
  constructor(private readonly gone: Gone | null = null) {}

  /** Parts added inside `make` are drawn only together with these units. */
  of(units: Of, make: () => void): this {
    this.needs = this.gone?.code(units) ?? this.needs;
    make();
    this.needs = [-1, -1];
    return this;
  }

  /** Parts added inside `make` belong to this wall. */
  wall(on: OnWall, make: () => void): this {
    this.on = on;
    make();
    this.on = null;
    return this;
  }
  /** height of the strip lights over the floors that follow */
  lamps(y: number): this {
    this.lampY = y;
    return this;
  }
  push(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4): this {
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv'] as const) g.setAttribute(k, geo.getAttribute(k).clone());
    if (geo.index) g.setIndex(geo.index.clone());
    g.applyMatrix4(m);
    const flat = g.index ? g.toNonIndexed() : g;
    const n = flat.getAttribute('position').count;
    const extra = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) extra.set(this.on ? [this.on.wall, this.on.base, this.on.top] : [-1, 0, this.lampY], i * 3);
    flat.setAttribute('aPart', new THREE.BufferAttribute(extra, 3));
    if (this.gone) {
      const of = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) of.set(this.needs, i * 2);
      flat.setAttribute('aOf', new THREE.BufferAttribute(of, 2));
    }
    const l = this.lists.get(mat) ?? [];
    l.push(flat);
    this.lists.set(mat, l);
    return this;
  }
  /** Box between two corners. */
  span(mat: THREE.Material, a: V3, b: V3): this {
    const s: V3 = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2])];
    if (s[0] < 1e-4 || s[1] < 1e-4 || s[2] < 1e-4) return this;
    return this.box(mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], s);
  }
  box(mat: THREE.Material, c: V3, s: V3, rot: V3 = [0, 0, 0]): this {
    return this.push(unitBox, mat, compose(c, rot, s));
  }
  /** Flat face; it looks to +z before it is turned. */
  plane(mat: THREE.Material, c: V3, w: number, h: number, rot: V3 = [0, 0, 0]): this {
    return this.push(unitPlane, mat, compose(c, rot, [w, h, 1]));
  }
  /** Horizontal face, looking up unless `down`. */
  floor(mat: THREE.Material, x0: number, z0: number, x1: number, z1: number, y: number, down = false): this {
    return this.plane(mat, [(x0 + x1) / 2, y, (z0 + z1) / 2], x1 - x0, z1 - z0, [down ? Math.PI / 2 : -Math.PI / 2, 0, 0]);
  }
  rod(mat: THREE.Material, a: V3, b: V3, r: number, seg = 8): this {
    let g = cylinders.get(seg);
    if (!g) cylinders.set(seg, (g = new THREE.CylinderGeometry(1, 1, 1, seg, 1)));
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const L = d.length();
    if (L < 1e-4) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return this.push(g, mat, new THREE.Matrix4().compose(va.add(vb).multiplyScalar(0.5), q, new THREE.Vector3(r, L, r)));
  }
  build(): Built[] {
    const out: Built[] = [];
    for (const [material, geos] of this.lists) {
      const geometry = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
      if (!geometry) continue;
      if (geos.length > 1) geos.forEach((g) => g.dispose());
      geometry.computeBoundingSphere();
      out.push({ geometry, material });
    }
    return out;
  }
}
function compose(c: V3, rot: V3, s: V3): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(...c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s));
}
