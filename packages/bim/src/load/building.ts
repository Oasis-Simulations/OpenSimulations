import * as THREE from 'three';
import type { Building, BuildingElement } from '../types';
import type { MergedMesh } from './merge';
import type { RawBuilding } from './ifc-read';

/** A mesh with many elements in it. It checks element boxes before triangles, so a click on a large model is quick. */
class ElementMesh extends THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial,
    private runs: Uint32Array,
    private boxes: THREE.Box3[],
    private hidden: Set<number>,
  ) {
    super(geometry, material);
  }
  elementOf(faceIndex: number): number {
    const at = faceIndex * 3;
    let lo = 0;
    let hi = this.runs.length / 3 - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.runs[mid * 3 + 1]! <= at) lo = mid;
      else hi = mid - 1;
    }
    const start = this.runs[lo * 3 + 1]!;
    return at >= start && at < start + this.runs[lo * 3 + 2]! ? this.runs[lo * 3]! : -1;
  }
  *runsOf(elements: ReadonlySet<number>): Generator<[number, number, number]> {
    for (let i = 0; i < this.runs.length; i += 3) if (elements.has(this.runs[i]!)) yield [this.runs[i]!, this.runs[i + 1]!, this.runs[i + 2]!];
  }
  override raycast(raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
    const { sphere, inverse, ray, a, b, c, point, at } = scratch;
    sphere.copy(this.geometry.boundingSphere!).applyMatrix4(this.matrixWorld);
    if (!raycaster.ray.intersectsSphere(sphere)) return;
    ray.copy(raycaster.ray).applyMatrix4(inverse.copy(this.matrixWorld).invert());
    const pos = this.geometry.getAttribute('position');
    const index = this.geometry.getIndex()!;
    // how far the ray has to go in this frame before it may hit, squared like the distances below
    const step = at.copy(ray.origin).add(ray.direction).applyMatrix4(this.matrixWorld).distanceTo(raycaster.ray.origin);
    const near = (Math.max(0, raycaster.near) / step) ** 2;
    for (let r = 0; r < this.runs.length; r += 3) {
      const e = this.runs[r]!;
      if (this.hidden.has(e) || !ray.intersectBox(this.boxes[e]!, at)) continue;
      let best = Infinity;
      let face = -1;
      const start = this.runs[r + 1]!;
      const end = start + this.runs[r + 2]!;
      for (let i = start; i < end; i += 3) {
        a.fromBufferAttribute(pos, index.getX(i));
        b.fromBufferAttribute(pos, index.getX(i + 1));
        c.fromBufferAttribute(pos, index.getX(i + 2));
        if (!ray.intersectTriangle(a, b, c, false, at)) continue;
        const d = at.distanceToSquared(ray.origin);
        if (d >= near && d < best) {
          best = d;
          face = i / 3;
          point.copy(at);
        }
      }
      if (face < 0) continue;
      const world = point.clone().applyMatrix4(this.matrixWorld);
      const distance = raycaster.ray.origin.distanceTo(world);
      if (distance > raycaster.far) continue;
      const [i0, i1, i2] = [index.getX(face * 3), index.getX(face * 3 + 1), index.getX(face * 3 + 2)];
      const normal = THREE.Triangle.getNormal(a.fromBufferAttribute(pos, i0), b.fromBufferAttribute(pos, i1), c.fromBufferAttribute(pos, i2), new THREE.Vector3());
      hits.push({ distance, point: world, object: this, faceIndex: face, face: { a: i0, b: i1, c: i2, normal, materialIndex: 0 } });
    }
  }
}
const scratch = {
  sphere: new THREE.Sphere(),
  inverse: new THREE.Matrix4(),
  ray: new THREE.Ray(),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  at: new THREE.Vector3(),
  point: new THREE.Vector3(),
};

function geometryOf(m: MergedMesh, boxes: THREE.Box3[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  const box = new THREE.Box3();
  for (let i = 0; i < m.runs.length; i += 3) box.union(boxes[m.runs[i]!]!);
  g.boundingBox = box;
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return g;
}

/** A geometry of its own with the same points: only what is set on it later is not shared. */
function sameShape(from: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry().setIndex(from.getIndex());
  for (const [k, v] of Object.entries(from.attributes)) g.setAttribute(k, v);
  for (const x of from.groups) g.addGroup(x.start, x.count, x.materialIndex);
  g.boundingBox = from.boundingBox;
  g.boundingSphere = from.boundingSphere;
  return g;
}

export function makeBuilding(raw: RawBuilding, format: Building['format'], name: string, started: number, extra: THREE.Mesh[]): Building {
  const elements: BuildingElement[] = raw.elements.map((e) => ({
    id: e.id,
    name: e.name,
    type: e.type,
    texts: e.texts,
    sources: e.sources,
    center: e.center,
    size: e.size,
    ...(raw.levels[e.level] ? { level: raw.levels[e.level]!.name } : {}),
    ...(e.parent >= 0 ? { parent: raw.elements[e.parent]!.id } : {}),
    ...(e.turned ? { turned: e.turned } : {}),
    ...(e.front ? { front: e.front } : {}),
    ...(e.frontKnown ? { frontKnown: true } : {}),
  }));
  const boxes = raw.elements.map((e) => new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...e.center), new THREE.Vector3(...e.size)).expandByScalar(1e-4));
  const number = new Map(elements.map((e, i) => [e.id, i]));
  const hidden = new Set<number>();
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  const clear = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.25,
    metalness: 0,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
  });
  const object = new THREE.Group();
  object.name = name;
  const meshes: ElementMesh[] = [];
  const levels = new Map<number, THREE.Group>();
  for (const m of raw.meshes) {
    let g = levels.get(m.level);
    if (!g) {
      levels.set(m.level, (g = new THREE.Group()));
      g.name = raw.levels[m.level]?.name ?? 'No level';
      object.add(g);
    }
    const mesh = new ElementMesh(geometryOf(m, boxes), m.clear ? clear : solid, m.runs, boxes, hidden);
    mesh.name = `${g.name}${m.clear ? ', see-through' : ''}`;
    if (m.clear) mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    meshes.push(mesh);
    g.add(mesh);
  }
  for (const m of extra) {
    // one shape at two places is one geometry in the file, and `aWhole` differs from place to place
    m.geometry = sameShape(m.geometry);
    // what is hidden cannot be hit, as in a mesh with many elements
    const cast = m.raycast;
    m.raycast = (raycaster, hits) => {
      if (!hidden.has(m.userData.element as number)) cast.call(m, raycaster, hits);
    };
    object.add(m);
  }
  const kept = new Map<ElementMesh, Map<number, Uint32Array>>();
  return {
    name,
    format,
    object,
    elements,
    bounds: { min: raw.min, max: raw.max },
    notes: raw.notes,
    levels: raw.levels,
    offset: raw.offset,
    stats: { drawCalls: meshes.length + extra.length, triangles: raw.triangles, ms: Math.round(performance.now() - started) },
    elementAt({ object: o, faceIndex }) {
      if (o instanceof ElementMesh && faceIndex !== null && faceIndex !== undefined) return elements[o.elementOf(faceIndex)] ?? null;
      const e = o.userData.element as number | undefined;
      return e === undefined ? null : (elements[e] ?? null);
    },
    setVisible(ids, visible) {
      const change = new Set<number>();
      for (const id of ids) {
        const e = number.get(id);
        if (e === undefined || hidden.has(e) === !visible) continue;
        change.add(e);
        if (visible) hidden.delete(e);
        else hidden.add(e);
      }
      if (!change.size) return;
      for (const mesh of meshes) {
        const index = mesh.geometry.getIndex()!;
        const array = index.array as Uint32Array;
        let store = kept.get(mesh);
        for (const [, start, n] of mesh.runsOf(change)) {
          if (visible) {
            const was = store?.get(start);
            if (was) array.set(was, start);
            store?.delete(start);
          } else {
            if (!store) kept.set(mesh, (store = new Map()));
            store.set(start, array.slice(start, start + n));
            array.fill(0, start, start + n);
          }
          index.addUpdateRange(start, n);
          index.needsUpdate = true;
        }
      }
      for (const m of extra) if (change.has(m.userData.element as number)) m.visible = visible;
    },
    keepWhole(ids) {
      const whole = new Set([...ids].flatMap((id) => number.get(id) ?? []));
      const flags = (g: THREE.BufferGeometry, fill: number) => {
        const a = new THREE.BufferAttribute(new Uint8Array(g.getAttribute('position').count).fill(fill), 1);
        g.setAttribute('aWhole', a);
        return a.array;
      };
      for (const mesh of meshes) {
        const to = flags(mesh.geometry, 0);
        // hidden elements have no triangles in the index now, only in what was kept of it
        const index = mesh.geometry.getIndex()!.array;
        for (const [, start, n] of mesh.runsOf(whole)) {
          const was = kept.get(mesh)?.get(start);
          for (let i = 0; i < n; i++) to[was ? was[i]! : index[start + i]!] = 1;
        }
      }
      for (const m of extra) flags(m.geometry, whole.has(m.userData.element as number) ? 1 : 0);
    },
    dispose() {
      for (const m of meshes) {
        m.geometry.dispose();
        m.geometry.setIndex(null);
        for (const k of Object.keys(m.geometry.attributes)) m.geometry.deleteAttribute(k);
      }
      for (const m of extra) {
        m.geometry.dispose();
        for (const mat of [m.material].flat()) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      }
      solid.dispose();
      clear.dispose();
      kept.clear();
      object.removeFromParent();
      object.clear();
    },
  };
}

export const sizeText = (bytes: number) => `${(bytes / 1048576).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;
