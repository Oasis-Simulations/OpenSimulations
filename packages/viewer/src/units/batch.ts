/**
 * Draws the many small meshes of the equipment in a few calls. Parts that share a material are
 * sent to the graphics card together, across units, through three's BatchedMesh.
 *
 * The units themselves are not touched: they stay in the scene as they are, and for the time of one
 * render the merged copies take their place. So exports, checks and everything else that reads the
 * scene see the real parts. A part that moves is drawn by itself again until it rests.
 */
import * as THREE from 'three';

/** a part has to rest this long before it goes back, in seconds */
const REST = 2;
/** when this many parts no longer fit what was merged, it is worth merging again */
const STALE = 40;

interface Part {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  batch: THREE.BatchedMesh;
  id: number;
  at: THREE.Matrix4;
  mask: number;
  center: THREE.Vector3;
  radius: number;
  /** drawn by itself until this time */
  loose: number;
  /** its shape or finish was exchanged: the merged copy is of no use any more */
  gone: boolean;
  shown: boolean;
  /** number of the last frame in which it was found, with everything above it visible */
  seen: number;
}

/** what every camera and light of the room looks at */
const SEEN = new THREE.Layers();
/** Can this mesh be drawn together with others? Only plain, opaque, single ones that the camera draws. */
export function mergeable(o: THREE.Object3D): o is THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || (o as THREE.BatchedMesh).isBatchedMesh) return false;
  // a unit can take a part out of the picture through its layers; its copy would bring it back
  if (!m.layers.test(SEEN)) return false;
  if (Array.isArray(m.material) || m.material.transparent || !m.material.visible || m.renderOrder !== 0) return false;
  const g = m.geometry;
  if (!g.attributes.position || Object.keys(g.morphAttributes).length || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  // some set numbers right before their own draw
  return m.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && m.customDepthMaterial === undefined;
}
/** Parts with the same key can go into one call. */
export function mergeKey(m: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): string {
  const g = m.geometry;
  const attributes = Object.keys(g.attributes)
    .sort()
    .map((k) => {
      const a = g.attributes[k]!;
      return `${k}${a.itemSize}${a.array.constructor.name}${a.normalized ? 'n' : ''}`;
    });
  return [m.material.uuid, m.castShadow, m.receiveShadow, !!g.index, ...attributes].join('|');
}

const eye = new THREE.Vector3();
const view = new THREE.Matrix4();
const frustum = new THREE.Frustum();
/** with some room around it, so that a slow turn does not change the list in every frame */
const inPicture = (p: Part) => frustum.planes.every((f) => f.distanceToPoint(p.center) > -p.radius - 0.3);
export class Merged {
  readonly group = new THREE.Group();
  private parts = new Map<THREE.Object3D, Part>();
  /** parts that had no partner with the same finish */
  private alone = new WeakSet<THREE.Object3D>();
  private frame = 0;
  private stray = 0;
  private hidden: Part[] = [];
  private scene: THREE.Object3D | null = null;

  constructor(private readonly root: THREE.Object3D) {
    this.group.name = 'merged';
    this.group.matrixAutoUpdate = false;
  }
  get size(): number {
    return this.parts.size;
  }
  /** Many parts came, went or changed since the last build. */
  get stale(): boolean {
    let gone = 0;
    for (const p of this.parts.values()) if (p.gone) gone++;
    return this.stray + gone > STALE;
  }

  /** Copy the parts together. Takes a good part of a tenth of a second for a large plant. */
  build(): void {
    this.dispose();
    this.root.updateWorldMatrix(true, true);
    const sets = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>();
    // also what is hidden now, as the units of a room out of sight; `swapIn` looks at that in each frame
    this.root.traverse((o) => {
      // a mirrored part would show its back
      if (!mergeable(o)) return;
      if (o.matrixWorld.determinant() <= 0) {
        this.alone.add(o);
        return;
      }
      const k = mergeKey(o);
      const l = sets.get(k);
      if (l) l.push(o);
      else sets.set(k, [o]);
    });
    // a finish that is used only once gains nothing. But all parts of one finish go the same way:
    // three would otherwise look up the program again each time it changes between the two kinds
    const uses = new Map<THREE.Material, number>();
    for (const l of sets.values()) uses.set(l[0]!.material, (uses.get(l[0]!.material) ?? 0) + l.length);
    for (const list of sets.values()) {
      if (uses.get(list[0]!.material)! < 2) {
        this.alone.add(list[0]!);
        continue;
      }
      const shapes = [...new Set(list.map((m) => m.geometry))];
      const vertices = shapes.reduce((n, g) => n + g.attributes.position!.count, 0);
      const indices = shapes.reduce((n, g) => n + (g.index?.count ?? 0), 0);
      const { material, castShadow, receiveShadow } = list[0]!;
      const batch = new THREE.BatchedMesh(list.length, vertices, indices, material);
      batch.castShadow = castShadow;
      batch.receiveShadow = receiveShadow;
      batch.frustumCulled = false;
      // both would send a table to the card for every batch and frame; the parts are chosen below
      batch.perObjectFrustumCulled = false;
      batch.sortObjects = false;
      const ids = new Map(shapes.map((g) => [g, batch.addGeometry(g)]));
      for (const mesh of list) {
        const g = mesh.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const id = batch.addInstance(ids.get(g)!);
        const at = mesh.matrixWorld.clone();
        batch.setMatrixAt(id, at);
        const s = g.boundingSphere!;
        this.parts.set(mesh, {
          mesh,
          geometry: g,
          material,
          batch,
          id,
          at,
          mask: 1,
          center: s.center.clone().applyMatrix4(at),
          radius: s.radius * at.getMaxScaleOnAxis(),
          loose: 0,
          gone: false,
          shown: true,
          seen: -1,
        });
      }
      this.group.add(batch);
    }
  }

  /**
   * Bring the copies up to date and let them take the place of the parts. `px` is the size of a
   * pixel one metre away: what is smaller than that is left out, and so is what lies beside the
   * picture. Without a camera all parts are shown, as a light map needs them. Returns true while
   * something moves.
   */
  swapIn(scene: THREE.Object3D, camera: THREE.Camera | null, px: number, time: number): boolean {
    // done here for the whole scene, so the render need not do it a second time
    scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    this.scene = scene;
    const frame = ++this.frame;
    this.stray = 0;
    const visit = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const p = this.parts.get(o);
      if (p) p.seen = frame;
      else if (!this.alone.has(o) && mergeable(o)) this.stray++;
      for (const c of o.children) visit(c);
    };
    visit(this.root);
    if (camera) {
      eye.setFromMatrixPosition(camera.matrixWorld);
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    }
    let moving = false;
    this.hidden.length = 0;
    for (const p of this.parts.values()) {
      const m = p.mesh;
      if (!p.gone && (m.geometry !== p.geometry || m.material !== p.material)) p.gone = true;
      if (!p.gone && !p.at.equals(m.matrixWorld)) {
        p.at.copy(m.matrixWorld);
        p.loose = time + REST;
      }
      const still = time >= p.loose;
      if (!still) moving = true;
      else if (p.loose > 0) {
        p.loose = 0;
        p.batch.setMatrixAt(p.id, p.at);
        const s = p.geometry.boundingSphere!;
        p.center.copy(s.center).applyMatrix4(p.at);
        p.radius = s.radius * p.at.getMaxScaleOnAxis();
      }
      const here = p.seen === frame && !p.gone && still && m.layers.test(SEEN);
      // half a pixel or less adds nothing but shimmer
      const show = here && (!camera || (p.radius > 0.4 * px * p.center.distanceTo(eye) && inPicture(p)));
      if (show !== p.shown) {
        p.shown = show;
        p.batch.setVisibleAt(p.id, show);
      }
      if (here) this.hidden.push(p);
    }
    for (const p of this.hidden) {
      p.mask = p.mesh.layers.mask;
      p.mesh.layers.mask = 0;
    }
    scene.add(this.group);
    return moving;
  }
  /** Give the scene back as it was. */
  swapOut(): void {
    for (const p of this.hidden) p.mesh.layers.mask = p.mask;
    this.hidden.length = 0;
    this.group.removeFromParent();
    if (this.scene) this.scene.matrixWorldAutoUpdate = true;
    this.scene = null;
  }
  dispose(): void {
    this.swapOut();
    for (const b of [...this.group.children]) {
      (b as THREE.BatchedMesh).dispose();
      b.removeFromParent();
    }
    this.parts.clear();
    // counted against the copies that are gone now
    this.stray = 0;
  }
}
