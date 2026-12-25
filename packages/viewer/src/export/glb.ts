/** The plant as one GLB file: equipment, rooms, trays and yards, without marks and sky. */
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { hitMaterial } from '@openline3d/scene-kit';
import { compact, picturesOf, tilesAsJpeg, type Compact } from './compact';
import type { Studio } from './studio';

const LEAVE_OUT = new Set(['marks', 'floor-marks', 'sky']);
const KEEP = ['shell', 'overhead', 'water-pipes', 'site', 'units', 'building'];

interface Job {
  shapes: Map<string, Compact>;
  known: Map<string, Compact>;
  /** the finish of the scene and the one that goes into the file */
  materials: Map<THREE.Material, THREE.Material>;
}

/** What the room draws itself, in world coordinates. */
const BUILT = new Set(['shell', 'overhead', 'site']);

export async function exportGlb(s: Studio): Promise<Blob> {
  const { scene } = s.get();
  const out = new THREE.Scene();
  out.name = 'plant';
  const job: Job = { shapes: new Map(), known: new Map(), materials: new Map() };
  scene.updateMatrixWorld(true);
  const field = reachOf(s);
  for (const name of KEEP) {
    const src = scene.getObjectByName(name);
    const g = src && copy(src, job, BUILT.has(name) ? field : Infinity, true);
    if (g) out.add(g);
  }
  const back = tilesAsJpeg(job.materials.values());
  try {
    const exporter = new GLTFExporter();
    // normals in whole numbers are never exactly one long; the exporter would make a float copy of each
    exporter.register((writer) => {
      Object.assign(writer, { isNormalizedNormalAttribute: () => true });
      return {};
    });
    const data = await exporter.parseAsync(out, { binary: true, onlyVisible: false, maxTextureSize: 2048 });
    return new Blob([data as ArrayBuffer], { type: 'model/gltf-binary' });
  } finally {
    back();
    for (const { geometry } of job.shapes.values()) geometry.dispose();
    for (const [from, to] of job.materials) if (from !== to) to.dispose();
  }
}

/** Lines that stand for a gap on the screen: in the file the real gap is enough. */
const screenOnly = (m: THREE.Material) => m.userData.screenOnly === true;

/** A copy that holds only plain meshes: other programs do not know our instancing or our own vertex data. */
function copy(o: THREE.Object3D, job: Job, field: number, top = false): THREE.Object3D | null {
  if (LEAVE_OUT.has(o.name)) return null;
  // the unit groups and the ceilings are hidden and shown by the camera; a hidden part inside a model is meant to be hidden
  if (!top && !o.visible && o.parent?.name !== 'units' && o.name !== 'lid') return null;
  if ((o as THREE.Light).isLight || (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Camera).isCamera) return null;
  const c = new THREE.Group();
  c.name = o.name;
  c.position.copy(o.position);
  c.quaternion.copy(o.quaternion);
  c.scale.copy(o.scale);
  for (const m of meshesOf(o, job, field)) c.add(m);
  for (const k of o.children) {
    const q = copy(k, job, field);
    if (q) c.add(q);
  }
  if (!c.children.length) return null;
  // one node is enough for one mesh
  const only = c.children[0]!;
  if (c.children.length === 1 && (only as THREE.Mesh).isMesh && !only.children.length && uniform(c.scale)) {
    only.position.multiply(c.scale).applyQuaternion(c.quaternion).add(c.position);
    only.quaternion.premultiply(c.quaternion);
    only.scale.multiply(c.scale);
    only.name = c.name;
    return only;
  }
  return c;
}
const uniform = (s: THREE.Vector3) => s.x > 0 && Math.abs(s.x - s.y) < 1e-6 && Math.abs(s.x - s.z) < 1e-6;

/** The mesh itself, or one for each instance; they all share one shape. */
function meshesOf(o: THREE.Object3D, job: Job, field: number): THREE.Mesh[] {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh) return [];
  const mat = (Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material) as THREE.Material;
  const plain =
    (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial || (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial;
  if (!plain || !mat.visible || mat === hitMaterial() || screenOnly(mat) || (mat.transparent && mat.opacity === 0)) return [];
  if (!mesh.geometry.attributes.position?.count) return [];
  if (field < Infinity) {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    if (mesh.geometry.boundingSphere!.radius > field) return [];
  }
  let finish = job.materials.get(mat);
  if (!finish) job.materials.set(mat, (finish = forFile(mat)));
  const mapped = picturesOf(finish).length > 0;
  // only the building is made in world coordinates
  const tile = field < Infinity ? Number(mat.userData.metresPerRepeat ?? 0) : 0;
  const key = `${mesh.geometry.uuid}|${mapped}|${tile}`;
  let shape = job.known.get(key);
  if (!shape) job.known.set(key, (shape = compact(mesh.geometry, mapped, job.shapes, tile)));
  const { geometry, center, scale } = shape;
  if (!geometry.index!.count) return [];
  const inst = o as THREE.InstancedMesh;
  const own = new THREE.Matrix4().makeScale(scale, scale, scale).setPosition(center);
  if (!inst.isInstancedMesh) return [placed(new THREE.Mesh(geometry, finish), own)];
  const out: THREE.Mesh[] = [];
  const at = new THREE.Matrix4();
  for (let i = 0; i < inst.count; i++) {
    inst.getMatrixAt(i, at);
    if (Math.abs(at.determinant()) < 1e-12) continue;
    out.push(placed(new THREE.Mesh(geometry, finish!), at.multiply(own)));
  }
  return out;
}
/** The finish without what only our shaders understand, and with colours that a file may hold. */
function forFile(m: THREE.Material): THREE.Material {
  const std = m as THREE.MeshStandardMaterial;
  const most = Math.max(std.color.r, std.color.g, std.color.b);
  if (most <= 1 && !m.userData.calm) return m;
  const c = std.clone();
  c.color.multiplyScalar(1 / Math.max(1, most));
  if (m.userData.calm) c.map = null;
  return c;
}
function placed(m: THREE.Mesh, at: THREE.Matrix4): THREE.Mesh {
  at.decompose(m.position, m.quaternion, m.scale);
  return m;
}
/** The endless field round the site and the long road help the picture, not a file. */
function reachOf(s: Studio): number {
  const b = s.place.space.bounds;
  return Math.max(b.x1 - b.x0, b.z1 - b.z0) * 1.2 + 25;
}
