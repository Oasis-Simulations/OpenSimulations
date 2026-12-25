/**
 * What is on the door of a device: relays, lamps, meters, warning labels. A model names its plate and its
 * handle; the rest is only there as shapes, so it is read from them. The tag of the selection keeps off it.
 */
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import type { Target } from '../space/targets';

type Face = Pick<Target, 'center' | 'size' | 'rotY' | 'normal'>;
/** side of a square of the raster, in metres */
const STEP = 0.035;
/** A shape that runs over this much of the door is the door itself, its frame or a seam. */
const WIDE = 0.6;
/** How far behind and before the face a shape still belongs to it, in metres. */
const BEHIND = 0.05;
const BEFORE = 0.3;

/** Boxes on the face of `t` that something stands on. `root` holds the shapes of its unit, in the room. */
export function busyOn(root: THREE.Object3D, t: Face): Face[] {
  const back = t.normal[0] * Math.sin(t.rotY) + t.normal[2] * Math.cos(t.rotY) < -0.5;
  const turn = t.rotY + (back ? Math.PI : 0);
  // the frame of the face: x along it, y up, z out to the reader
  const home = new THREE.Matrix4()
    .makeRotationY(turn)
    .setPosition(...t.center)
    .invert();
  const [w, h, d] = t.size;
  const nx = Math.max(4, Math.min(40, Math.round(w / STEP)));
  const ny = Math.max(4, Math.min(60, Math.round(h / STEP)));
  const taken = new Uint8Array(nx * ny);
  const at = new THREE.Matrix4();
  const one = new THREE.Matrix4();
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  const near = (b: THREE.Box3) => b.min.x < w / 2 && b.max.x > -w / 2 && b.min.y < h / 2 && b.max.y > -h / 2 && b.max.z > d / 2 - BEHIND && b.min.z < d / 2 + BEFORE;
  const mark = (geometry: THREE.BufferGeometry) => {
    geometry.boundingBox ?? geometry.computeBoundingBox();
    if (!near(box.copy(geometry.boundingBox!).applyMatrix4(at))) return;
    const pos = geometry.getAttribute('position');
    const index = geometry.index;
    const n = index ? index.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      box.makeEmpty();
      for (let k = 0; k < 3; k++) box.expandByPoint(p.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k).applyMatrix4(at));
      if (!near(box) || box.max.x - box.min.x > w * WIDE || box.max.y - box.min.y > h * WIDE) continue;
      const cell = (v: number, size: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor((v / size + 0.5) * count)));
      const [x0, x1] = [cell(box.min.x, w, nx), cell(box.max.x, w, nx)];
      const [y0, y1] = [cell(box.min.y, h, ny), cell(box.max.y, h, ny)];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) taken[y * nx + x] = 1;
    }
  };
  root.updateWorldMatrix(true, true);
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry.getAttribute('position')) return;
    const many = m as THREE.InstancedMesh;
    if (!many.isInstancedMesh) {
      at.multiplyMatrices(home, m.matrixWorld);
      return mark(m.geometry);
    }
    for (let i = 0; i < many.count; i++) {
      many.getMatrixAt(i, one);
      at.multiplyMatrices(home, m.matrixWorld).multiply(one);
      mark(m.geometry);
    }
  });
  return runs(taken, nx, ny).map(([x0, x1, y0, y1]) => {
    const [x, y] = [((x0 + x1) / 2 / nx - 0.5) * w, ((y0 + y1) / 2 / ny - 0.5) * h];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const center: V3 = [t.center[0] + x * c, t.center[1] + y, t.center[2] - x * s];
    return { center, size: [((x1 - x0) / nx) * w, ((y1 - y0) / ny) * h, d], rotY: t.rotY, normal: t.normal };
  });
}
/** Taken squares as few boxes: runs along a row, and rows with the same run one above the other. */
function runs(taken: Uint8Array, nx: number, ny: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      if (!taken[y * nx + x]) continue;
      const from = x;
      while (x < nx && taken[y * nx + x]) x++;
      const above = out.find((r) => r[0] === from && r[1] === x && r[3] === y);
      if (above) above[3] = y + 1;
      else out.push([from, x, y, y + 1]);
    }
  return out;
}
