/** A building of plain blocks with the shape a loaded BIM model has, to try the viewer without a file. */
import * as THREE from 'three';
import type { AnchorMap, Model, V3 } from '@openline3d/core';
import type { RoomViewProps } from '@openline3d/viewer';

type Given = NonNullable<RoomViewProps['building']>;
type Element = Given['building']['elements'][number];

export function blockBuilding(model: Model): Given {
  const object = new THREE.Group();
  const elements: Element[] = [];
  const anchors: AnchorMap = {};
  const mat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const [concrete, wall, gear, other] = [mat('#a8aca9'), mat('#dcdcd6'), mat('#aeb3b2'), mat('#8d9698')];
  const add = (type: string, name: string, center: V3, size: V3, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
    mesh.position.set(...center);
    mesh.name = name;
    object.add(mesh);
    const e: Element = { id: `${type}-${elements.length}`, name, type, texts: [name], center, size };
    elements.push(e);
    return e;
  };
  const list = [...model.assemblies.values()].slice(0, 10);
  const W = 30;
  const D = 16;
  for (const [y, name] of [
    [-0.1, 'Slab 1'],
    [4.4, 'Slab 2'],
  ] as const)
    add('IFCSLAB', name, [0, y, 0], [W, 0.2, D], concrete);
  add('IFCROOF', 'Roof', [0, 8.6, 0], [W, 0.2, D], concrete);
  for (const y of [2.15, 6.5]) {
    add('IFCWALL', 'North wall', [0, y, -D / 2], [W, 4.3, 0.2], wall);
    add('IFCWALL', 'South wall west', [-8.5, y, D / 2], [13, 4.3, 0.2], wall);
    add('IFCWALL', 'South wall east', [8.5, y, D / 2], [13, 4.3, 0.2], wall);
    add('IFCWALL', 'West wall', [-W / 2, y, 0], [0.2, 4.3, D], wall);
    add('IFCWALL', 'East wall', [W / 2, y, 0], [0.2, 4.3, D], wall);
  }
  add('IFCWALL', 'Partition', [0, 2.15, -4.6], [0.2, 4.3, 6.6], wall);
  list.forEach((a, i) => {
    const row = i % 2;
    const x = -W / 2 + 3.2 + Math.floor(i / 2) * 5.6;
    const size: V3 = [3.4, 2.3, 1];
    const center: V3 = [x, 1.15, row ? 5.6 : -6.6];
    const e = add('IFCELECTRICDISTRIBUTIONBOARD', a.tag, center, size, gear);
    anchors[a.id] = { id: a.id, center, size, normal: [0, 0, row ? -1 : 1], host: e.id };
  });
  for (let i = 0; i < 4; i++) add('IFCUNITARYEQUIPMENT', `Unit ${i + 1}`, [-9 + i * 6, 5.6, 0], [1.6, 2, 1.2], other);
  return {
    anchors,
    building: {
      name: 'Block building',
      format: 'glb',
      object,
      elements,
      bounds: { min: [-W / 2 - 0.1, -0.2, -D / 2 - 0.1], max: [W / 2 + 0.1, 8.7, D / 2 + 0.1] },
      notes: [],
      levels: [
        { name: 'Level 1', y: 0 },
        { name: 'Level 2', y: 4.5 },
      ],
      offset: [0, 0, 0],
      elementAt: () => null,
      setVisible: () => undefined,
      dispose: () => undefined,
      stats: { drawCalls: elements.length, triangles: elements.length * 12, ms: 0 },
    },
  };
}
