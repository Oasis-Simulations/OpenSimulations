/** Training pictures: a walk past every unit, with a box for each lineup, device and nameplate in view. */
import * as THREE from 'three';
import { strToU8, zip, type AsyncZippable } from 'fflate';
import type { LabelExport, RoomViewHandle } from '../index';
import { cornersOf } from '../camera/frame';
import { EYE } from '../camera/walk';
import { FOV } from '../camera/poses';
import { rayBox, type Target } from '../space/targets';
import { boxesOf, Coco, hullArea, inFront, readme, worthABox, type Found } from './coco';
import { shotsOf } from './poses';
import { drawNow, frame, setMarks, toBlob, type Studio } from './studio';

type LabelOptions = NonNullable<Parameters<RoomViewHandle['exportLabels']>[0]>;
type Pass = 'assembly' | 'device' | 'nameplate';
const PASSES: readonly Pass[] = ['assembly', 'device', 'nameplate'];
const PLATES = new Set(['nameplate', 'label']);

/** What a box is called: the kind of unit, the kind of device, or a nameplate. */
export function classOf(t: Target, s: Pick<Studio, 'place' | 'model'>): { pass: Pass; name: string } | null {
  const model = s.model();
  if (PLATES.has(t.part)) return { pass: 'nameplate', name: 'nameplate' };
  if (t.body) {
    const kind = s.place.plan.units.find((u) => u.key === t.host)?.kind ?? model.assemblies.get(t.id)?.kind ?? model.nodes.get(t.id)?.node.type;
    return kind ? { pass: 'assembly', name: kind } : null;
  }
  if (t.part !== 'cell') return null;
  const type = model.nodes.get(t.id)?.node.type;
  return type ? { pass: 'device', name: type } : null;
}

/** One zip of all files. It rejects when the signal says stop, whether before it began or half way. */
export async function zipped(files: AsyncZippable, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  let halt = () => undefined as void;
  try {
    return await new Promise((ok, no) => {
      const stop = zip(files, (e, d) => (e ? no(e) : ok(d)));
      halt = () => {
        stop();
        no(signal!.reason);
      };
      signal?.addEventListener('abort', halt);
    });
  } finally {
    signal?.removeEventListener('abort', halt);
  }
}

export async function exportLabels(s: Studio, o: LabelOptions = {}): Promise<LabelExport> {
  const width = Math.round(Math.min(4096, Math.max(320, o.width ?? 1280)));
  const height = Math.round(Math.min(4096, Math.max(240, o.height ?? 960)));
  const { gl, scene, setSize, setDpr, size, viewport } = s.get();
  const camera = s.get().camera as THREE.PerspectiveCamera;
  const { view, place } = s;
  if (view.frozen) throw new Error('An export is already running.');
  const was = {
    size: { ...size },
    dpr: viewport.dpr,
    pos: camera.position.clone(),
    quat: camera.quaternion.clone(),
    fov: camera.fov,
    rig: { ...view.rig, target: view.rig.target.clone() },
    sight: view.sight,
    away: view.away,
  };
  const model = s.model();
  const shots = shotsOf(place.targets, place.space, FOV.walk, width / height);
  const files: AsyncZippable = {};
  const coco = new Coco();
  const names = new Set<string>();
  const ids = new IdPass(
    place.targets.map((t) => ({ t, c: classOf(t, s) })).flatMap(({ t, c }) => (c ? [{ t, ...c }] : [])),
    width,
    height,
  );
  view.frozen = true;
  const showMarks = setMarks(scene, false);
  try {
    setDpr(1);
    setSize(width, height, size.top, size.left);
    Object.assign(view.rig, { high: false, walking: true, outside: false, moving: false, lid: 1 });
    // units that stood in the way of the camera before are in these pictures
    view.stepAside(false);
    await frame();
    await frame();
    let left = -1;
    for (const [i, shot] of shots.entries()) {
      o.signal?.throwIfAborted();
      const { eye, at } = shot.pose;
      const room = place.space.roomAt(eye[0], eye[2], eye[1] - EYE);
      const outside = !room || room.outdoor;
      view.sight = place.building ? null : new Set(place.plan.rooms.filter((r) => (outside ? r.outdoor : r.id === room.id)).map((r) => r.id));
      view.rig.outside = outside;
      view.rig.target.set(...at);
      camera.fov = FOV.walk;
      camera.aspect = width / height;
      camera.near = 0.05;
      camera.position.set(...eye);
      camera.lookAt(...at);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      // light and walls ease to a new place; a few frames let them arrive
      const settle = left !== Number(outside) ? 40 : 2;
      left = Number(outside);
      for (let k = 0; k < settle; k++) drawNow(s);
      drawNow(s);
      const picture = toBlob(gl.domElement, 'image/jpeg', 0.92);
      const found: Found[] = ids
        .look(gl, scene, camera, view.sight)
        .map((f) => ({ category: f.name, group: f.pass, box: f.box, node: f.t.id, tag: model.nodes.get(f.t.id)?.tag ?? model.assemblies.get(f.t.id)?.tag ?? f.t.id }));
      const file = `${String(i + 1).padStart(4, '0')}-${shot.view}.jpg`;
      files[`images/${file}`] = [new Uint8Array(await (await picture).arrayBuffer()), { level: 0 }];
      coco.add(`images/${file}`, width, height, found);
      found.forEach((f) => names.add(f.category));
      o.onProgress?.((i + 1) / (shots.length + 1));
      await frame();
    }
    const { images, boxes } = coco.counts;
    const title = model.doc.name;
    files['annotations.json'] = strToU8(JSON.stringify(coco.toJSON(title)));
    files['README.txt'] = strToU8(readme(title, images, boxes, [...names].sort()));
    const data = await zipped(files, o.signal);
    o.onProgress?.(1);
    return { file: new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), images, boxes };
  } finally {
    ids.dispose();
    showMarks();
    camera.position.copy(was.pos);
    camera.quaternion.copy(was.quat);
    camera.fov = was.fov;
    const { target, ...rig } = was.rig;
    Object.assign(view.rig, rig);
    view.rig.target.copy(target);
    view.sight = was.sight;
    view.away = was.away;
    setDpr(was.dpr);
    setSize(was.size.width, was.size.height, was.size.top, was.size.left);
    camera.aspect = was.size.width / Math.max(1, was.size.height);
    camera.updateProjectionMatrix();
    view.frozen = false;
    view.wake();
  }
}

interface Item {
  t: Target;
  pass: Pass;
  name: string;
}
/** Draws the scene as plain depth and the boxes as numbers, so a hidden part leaves no pixels. */
class IdPass {
  private rt: THREE.WebGLRenderTarget;
  private px: Uint8Array;
  private boxes = new THREE.Scene();
  private meshes: { mesh: THREE.Mesh; item: Item; mat: THREE.MeshBasicMaterial }[] = [];
  private depth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private geo = new THREE.BoxGeometry(1, 1, 1);
  constructor(
    items: Item[],
    private w: number,
    private h: number,
  ) {
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.px = new Uint8Array(w * h * 4);
    items.forEach((item, i) => {
      const id = i + 1;
      const mat = new THREE.MeshBasicMaterial({ toneMapped: false, fog: false });
      mat.color.setRGB((id & 255) / 255, (id >> 8) / 255, 0, THREE.LinearSRGBColorSpace);
      const mesh = new THREE.Mesh(this.geo, mat);
      // a part's box reaches a little out of the steel it stands for, so the steel does not hide it
      const pad = item.pass === 'assembly' ? 0.1 : item.pass === 'device' ? 0.12 : 0.05;
      mesh.position.set(...item.t.center);
      mesh.rotation.y = item.t.rotY;
      mesh.scale.set(item.t.size[0], item.t.size[1], item.t.size[2] + pad);
      mesh.updateMatrixWorld();
      this.boxes.add(mesh);
      this.meshes.push({ mesh, item, mat });
    });
  }
  look(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sight: Set<string> | null) {
    const out: (Item & { box: { x0: number; y0: number; x1: number; y1: number; pixels: number } })[] = [];
    const hidden: THREE.Object3D[] = [];
    scene.traverseVisible((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o.name === 'sky' && o.parent === scene) || (m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0 || !m.visible))) hidden.push(o);
    });
    hidden.forEach((o) => (o.visible = false));
    const keep = {
      target: gl.getRenderTarget(),
      auto: gl.autoClear,
      color: gl.getClearColor(new THREE.Color()),
      alpha: gl.getClearAlpha(),
      bg: scene.background,
      over: scene.overrideMaterial,
    };
    try {
      scene.overrideMaterial = this.depth;
      scene.background = null;
      gl.setRenderTarget(this.rt);
      gl.setClearColor(0, 0);
      for (const pass of PASSES) {
        gl.autoClear = true;
        gl.render(scene, camera);
        gl.autoClear = false;
        for (const m of this.meshes) m.mesh.visible = m.item.pass === pass && (!sight || m.item.t.room === null || sight.has(m.item.t.room));
        gl.render(this.boxes, camera);
        gl.readRenderTargetPixels(this.rt, 0, 0, this.w, this.h, this.px);
        for (const [id, box] of boxesOf(this.px, this.w, this.h)) {
          const item = this.meshes[id - 1]?.item;
          if (!item) continue;
          const whole = this.area(item.t, camera);
          if (whole !== null && worthABox(box, whole, this.w * this.h)) out.push({ ...item, box });
        }
      }
    } finally {
      Object.assign(scene, { overrideMaterial: keep.over, background: keep.bg });
      gl.setRenderTarget(keep.target);
      gl.autoClear = keep.auto;
      gl.setClearColor(keep.color, keep.alpha);
      hidden.forEach((o) => (o.visible = true));
    }
    return out;
  }
  /** Pixels the whole item would cover with nothing in front of it; null when the camera is inside it. */
  private area(t: Target, camera: THREE.PerspectiveCamera): number | null {
    if (rayBox(t, camera.position.toArray(), [0, 1, 0]) === 0 && Math.abs(camera.position.y - t.center[1]) < t.size[1] / 2) return null;
    const v = new THREE.Vector3();
    // in the order of `cornersOf`, by which `inFront` finds the edges
    const corners = cornersOf(t).map((p) =>
      v
        .set(...p)
        .applyMatrix4(camera.matrixWorldInverse)
        .toArray(),
    );
    const pts = inFront(corners, camera.near).map((p): [number, number] => {
      v.set(...p).applyMatrix4(camera.projectionMatrix);
      return [(v.x * this.w) / 2, (v.y * this.h) / 2];
    });
    if (pts.length < 3) return null;
    return hullArea(pts);
  }
  dispose() {
    this.rt.dispose();
    this.geo.dispose();
    this.depth.dispose();
    this.meshes.forEach((m) => m.mat.dispose());
  }
}
