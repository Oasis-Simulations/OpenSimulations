import * as T from 'three';
import type { Model } from '@openline3d/core';
import type { Plan } from './plan';

export function routes(plan: Plan, model: Model) {
  const segments: { id: string; x: number; z: number; w: number; d: number; y: number }[] = [];
  function bend(id: string, x: number, z: number, tx: number, tz: number, y: number) {
    const w = Math.abs(tx-x), d = Math.abs(tz-z);
    if (w + d > .005) segments.push({id, x: (x+tx)/2, z: (z+tz)/2, w, d, y});
  }
  for (const [i, edge] of model.doc.edges.entries()) {
    const a = plan.byId.get(edge.from), b = plan.byId.get(edge.to);
    if (!a || !b || a === b) continue;
    const sign = b.row < a.row ? -1 : 1;
    const lane = (i % 5 - 2) * .15;
    const z = a.z + sign * (1.65 + lane);
    const x1 = a.x + lane, x2 = b.x - lane;
    const y = .045 + .002 * (i % 5);
    bend(edge.id,x1,a.z,x1,z,y);
    bend(edge.id,x1,z,x2,z,y);
    bend(edge.id,x2,z,x2,b.z,y);
  }
  const geometry = new T.BoxGeometry();
  const layer = () => new T.InstancedMesh(geometry, new T.MeshBasicMaterial(), segments.length);
  const sleeving = layer(), wires = layer();
  const shape = new T.Object3D();
  const color = new T.Color();
  const coat = (selected: string | null) => {
    segments.forEach(({id,x,z,w,d,y},i) => {
      const focus = id === selected;
      const size = focus ? .175 : .108;
      shape.position.set(x,y+(focus ? .046 : 0),z);
      shape.scale.set(w+size,.026,d+size);
      shape.updateMatrix();
      sleeving.setMatrixAt(i,shape.matrix);
      sleeving.setColorAt(i, color.set(focus ? '#057f8c' : '#778a99'));
      shape.position.y += .024;
      shape.scale.set(w+size*.56,.014,d+size*.56);
      shape.updateMatrix();
      wires.setMatrixAt(i,shape.matrix);
    });
    sleeving.instanceMatrix.needsUpdate = wires.instanceMatrix.needsUpdate = true;
    if (sleeving.instanceColor) sleeving.instanceColor.needsUpdate = true;
  };
  coat(null);
  wires.userData.ids = sleeving.userData.ids = segments.map(s => s.id);
  return {
    meshes: [sleeving,wires], coat,
    illuminate(paint: (key: string) => T.Color) {
      segments.forEach(({id},i) => wires.setColorAt(i,paint(id)));
      if (wires.instanceColor) wires.instanceColor.needsUpdate = true;
    }
  };
}
