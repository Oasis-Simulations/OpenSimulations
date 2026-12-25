/** Merged geometry for the conductors: lit jackets, and the flat ribbon that carries the state. */
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';

const RADIAL = 7;
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Round the corners of a polyline the way a cable turns, and drop repeated points. */
export function bend(pts: readonly V3[], radius = 0.22, steps = 4): V3[] {
  const clean: V3[] = [];
  for (const p of pts) {
    const last = clean[clean.length - 1];
    if (!last || len(sub(p, last)) > 1e-4) clean.push(p);
  }
  if (clean.length < 3) return clean;
  const out: V3[] = [clean[0]!];
  for (let i = 1; i < clean.length - 1; i++) {
    const a = clean[i - 1]!;
    const p = clean[i]!;
    const b = clean[i + 1]!;
    const la = len(sub(p, a));
    const lb = len(sub(b, p));
    const r = Math.min(radius, la / 2, lb / 2);
    const p0 = lerp(p, a, r / la);
    const p2 = lerp(p, b, r / lb);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push([0, 1, 2].map((j) => u * u * p0[j]! + 2 * u * t * p[j]! + t * t * p2[j]!) as V3);
    }
  }
  out.push(clean[clean.length - 1]!);
  return out;
}

/** Put points on a line at most `step` apart, so that a value can change along it. */
export function densify(pts: readonly V3[], step: number): V3[] {
  const out: V3[] = pts.length ? [pts[0]!] : [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const n = Math.max(1, Math.ceil(len(sub(b, a)) / step));
    for (let k = 1; k <= n; k++) out.push(k === n ? b : lerp(a, b, k / n));
  }
  return out;
}

export class Tubes {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private of: number[] = [];
  private index: number[] = [];

  /** `of`: codes of the units it goes with, see room/gone.ts */
  add(pts: readonly V3[], radius: number, of: readonly [number, number] = [-1, -1]): void {
    const n = pts.length;
    if (n < 2) return;
    const T = pts.map((_, i) => new THREE.Vector3(...pts[Math.min(n - 1, i + 1)]!).sub(new THREE.Vector3(...pts[Math.max(0, i - 1)]!)).normalize());
    let N = Math.abs(T[0]!.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const base = this.position.length / 3;
    let dist = 0;
    pts.forEach((p, i) => {
      if (i > 0) dist += len(sub(p, pts[i - 1]!));
      const t = T[i]!;
      // carry the frame along, so the jacket does not twist at a corner
      N = N.clone().addScaledVector(t, -N.dot(t));
      if (N.lengthSq() < 1e-8) N = new THREE.Vector3(1, 0, 0).cross(t);
      N.normalize();
      const B = new THREE.Vector3().crossVectors(t, N);
      for (let k = 0; k <= RADIAL; k++) {
        const th = (k / RADIAL) * Math.PI * 2;
        const [c, s] = [Math.cos(th), Math.sin(th)];
        const [x, y, z] = [N.x * c + B.x * s, N.y * c + B.y * s, N.z * c + B.z * s];
        this.position.push(p[0] + x * radius, p[1] + y * radius, p[2] + z * radius);
        this.normal.push(x, y, z);
        this.uv.push(k / RADIAL, dist);
        this.of.push(...of);
      }
    });
    const ring = RADIAL + 1;
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < RADIAL; k++) {
        const a = base + i * ring + k;
        this.index.push(a, a + 1, a + ring, a + 1, a + ring + 1, a + ring);
      }
  }
  build(): THREE.BufferGeometry | null {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aOf', new THREE.Float32BufferAttribute(this.of, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** A strip two vertices wide. The vertex shader turns it to the viewer and sets its width. */
export class Ribbons {
  private position: number[] = [];
  private tan: number[] = [];
  /** side, distance along the route, edge number */
  private along: number[] = [];
  /** size class, lift towards the viewer, 1 under ground */
  private kind: number[] = [];
  private of: number[] = [];
  private index: number[] = [];
  /** one per pair of vertices, in the order of `lead`: where it is and which way the line runs there */
  readonly spots: { p: V3; t: V3; edge: number }[] = [];

  /** `from` is how far along its route it starts, `of` as for the tubes. Returns how far it goes. */
  add(pts: readonly V3[], edge: number, weight: number, lift: number | ((p: V3) => number), buried: boolean, from = 0, of: readonly [number, number] = [-1, -1]): number {
    const n = pts.length;
    if (n < 2) return from;
    const base = this.position.length / 3;
    let dist = from;
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      if (i > 0) dist += len(sub(p, pts[i - 1]!));
      const t = sub(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - 1)]!);
      const l = len(t) || 1;
      this.spots.push({ p, t: [t[0] / l, t[1] / l, t[2] / l], edge });
      const off = typeof lift === 'number' ? lift : lift(p);
      for (const s of [-1, 1]) {
        this.position.push(...p);
        this.tan.push(t[0] / l, t[1] / l, t[2] / l);
        this.along.push(s, dist, edge);
        this.kind.push(weight, off, buried ? 1 : 0);
        this.of.push(...of);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      this.index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    return dist;
  }
  build(): THREE.BufferGeometry | null {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('aTan', new THREE.Float32BufferAttribute(this.tan, 3));
    g.setAttribute('aAlong', new THREE.Float32BufferAttribute(this.along, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.kind, 3));
    g.setAttribute('aOf', new THREE.Float32BufferAttribute(this.of, 2));
    g.setAttribute('aLead', new THREE.Float32BufferAttribute(new Float32Array(this.spots.length * 2).fill(1), 1));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}
