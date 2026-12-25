import * as THREE from 'three';
import { coatedMaterial, once, type V3 } from '@openline3d/scene-kit';
export const foam = () => once('foam', () => new THREE.MeshStandardMaterial({ color: '#2b2e30', roughness: 0.86, metalness: 0, envMapIntensity: 0.45 }));
/** Smooth white PVC jacket over pipe insulation. */
export const jacket = () => once('pipe-jacket', () => new THREE.MeshStandardMaterial({ color: '#dadcd9', roughness: 0.46, metalness: 0, envMapIntensity: 0.6 }));
/** Enamel on castings: rougher than powder coat. */
export const enamel = (color: string) => coatedMaterial(color, 0.46, 0.12, 0.7);

/** A pipe through `pts` with rounded corners of radius `bend`, open at both ends. */
export function sweep(pts: readonly V3[], r: number, bend: number, seg = 16, arc = 5): THREE.BufferGeometry {
  const P = pts.map((p) => new THREE.Vector3(...p));
  const path: THREE.Vector3[] = [P[0]!];
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i]!.clone().sub(P[i - 1]!);
    const b = P[i + 1]!.clone().sub(P[i]!);
    const la = a.length();
    const lb = b.length();
    a.normalize();
    b.normalize();
    const turn = a.angleTo(b);
    if (turn < 0.01) continue;
    const cut = Math.min(bend * Math.tan(turn / 2), la * 0.499, lb * 0.499);
    const from = P[i]!.clone().addScaledVector(a, -cut);
    const R = cut / Math.tan(turn / 2);
    const n = b.clone().addScaledVector(a, -a.dot(b)).normalize();
    const c = from.clone().addScaledVector(n, R);
    for (let k = 0; k <= arc; k++) {
      const t = (turn * k) / arc;
      path.push(
        c
          .clone()
          .addScaledVector(n, -R * Math.cos(t))
          .addScaledVector(a, R * Math.sin(t)),
      );
    }
  }
  path.push(P[P.length - 1]!);
  return tube(path, () => r, seg);
}
/** A tube along a fine path whose radius may change from point to point. */
export function tube(path: readonly THREE.Vector3[], radius: (i: number) => number, seg = 16): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const t0 = path[1]!.clone().sub(path[0]!).normalize();
  let u = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  path.forEach((p, i) => {
    const r = radius(i);
    const t = path[Math.min(i + 1, path.length - 1)]!.clone()
      .sub(path[Math.max(i - 1, 0)]!)
      .normalize();
    u = u.clone().addScaledVector(t, -u.dot(t)).normalize();
    const v = t.clone().cross(u);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      nor.push(n.x, n.y, n.z);
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      uv.push(k / seg, i);
      if (i < path.length - 1 && k < seg) {
        const q = i * (seg + 1) + k;
        idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
