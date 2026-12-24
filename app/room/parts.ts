import * as T from 'three';
import type { Model } from '@openline3d/core';

type Part = { id?: string; color: string; matrix: T.Matrix4 };
type Plate = { id: string; x: number; y: number; z: number; w: number };
const shape = new T.Object3D();

function part(x: number, y: number, z: number, w: number, h: number, d: number, color: string, id?: string, rx = 0, ry = 0, rz = 0) {
  shape.position.set(x, y, z);
  shape.rotation.set(rx, ry, rz);
  shape.scale.set(w, h, d);
  shape.updateMatrix();
  return { id, color, matrix: shape.matrix.clone() };
}

// Reuse the same solids for the whole floor. Part ids survive batching so a
// breaker face in the middle of a lineup can still be picked individually.
export class Parts {
  x = 0;
  z = 0;
  id?: string;
  boxes: Part[] = [];
  cylinders: Part[] = [];
  lamps: Part[] = [];
  plates: Plate[] = [];
  shadows: Part[] = [];

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, ry = 0) {
    this.boxes.push(part(this.x + x, y, this.z + z, w, h, d, color, this.id, 0, ry));
  }
  drum(x: number, y: number, z: number, r: number, h: number, color: string, axis: 'x'|'y'|'z' = 'y') {
    this.cylinders.push(part(this.x + x, y, this.z + z, r, h, r, color, this.id, axis === 'z' ? Math.PI/2 : 0, 0, axis === 'x' ? Math.PI/2 : 0));
  }
  lamp(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.lamps.push(part(this.x + x, y, this.z + z, w, h, d, '#667a89', this.id));
  }
  plate(x: number, y: number, z: number, w: number) {
    if (this.id) this.plates.push({id: this.id, x: this.x + x, y, z: this.z + z, w});
  }
  shadow(w: number, d: number, y = .009) {
    this.shadows.push(part(this.x, y, this.z, w, d, 1, y < 0 ? '#7d92a2' : '#132c42', undefined, -Math.PI / 2));
  }
  build(scene: T.Scene, model: Model) {
    const solid = new T.MeshStandardMaterial({ roughness: .72, metalness: .08 });
    const pick: T.InstancedMesh[] = [];
    function batch(parts: Part[], geo: T.BufferGeometry, material: T.Material) {
      const mesh = new T.InstancedMesh(geo, material, parts.length);
      const color = new T.Color();
      parts.forEach((p,i) => {
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, color.set(p.color));
      });
      mesh.userData.ids = parts.map(p => p.id);
      mesh.castShadow = mesh.receiveShadow = material === solid;
      scene.add(mesh);
      return mesh;
    }
    const cube = new T.BoxGeometry();
    pick.push(batch(this.boxes, cube, solid), batch(this.cylinders, new T.CylinderGeometry(1,1,1,24), solid));
    const lights = batch(this.lamps, cube, new T.MeshBasicMaterial());
    pick.push(lights);
    const shade = document.createElement('canvas');
    shade.width = shade.height = 128;
    const brush = shade.getContext('2d')!;
    brush.fillStyle = '#ffffff';
    brush.filter = 'blur(6px)';
    brush.fillRect(18,18,92,92);
    const shadow = new T.MeshBasicMaterial({ map: new T.CanvasTexture(shade), transparent: true, opacity: .46, depthWrite: false });
    batch(this.shadows, new T.PlaneGeometry(), shadow);
    for (let offset = 0; offset < this.plates.length; offset += 256) {
      nameplates(scene, model, this.plates.slice(offset, offset + 256));
    }
    return {pick, illuminate: (color: (id: string) => T.Color) => {
      this.lamps.forEach((lamp,i) => lights.setColorAt(i, color(lamp.id!)));
      if (lights.instanceColor) lights.instanceColor.needsUpdate = true;
    }};
  }
}

function nameplates(scene: T.Scene, model: Model, plates: Plate[]) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 64 * Math.ceil(plates.length / 8);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#172e42';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'center';
  const pos: number[] = [], uv: number[] = [];
  plates.forEach(({id,x,y,z,w}, i) => {
    const col = i % 8, row = Math.floor(i / 8);
    ctx.fillText(model.nodes.get(id)?.tag ?? model.assemblies.get(id)?.tag ?? id, col * 256 + 128, row * 64 + 46, 238);
    for (const [u,v] of [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]]) {
      pos.push(x + w * (u-.5), y + w * .25 * (v-.5), z);
      uv.push((col + u)/8, 1 - ((row + 1 - v) * 64) / canvas.height);
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  scene.add(new T.Mesh(geo, new T.MeshBasicMaterial({ map })));
}
