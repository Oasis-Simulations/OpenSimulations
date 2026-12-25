/** A small plant drawn by hand: a yard, an electrical room, a hall with a raised floor, one door between them. */
import type { PartBox, PlacedUnit, RoomPlan, V3 } from '@openline3d/core';

function unit(key: string, room: string, pos: V3, rotY: number, size: V3, cells: PartBox[] = [], outdoor = false): PlacedUnit {
  return {
    key,
    kind: 'lv-switchgear',
    ids: [key],
    tag: key,
    pos,
    rotY,
    room,
    siting: outdoor ? 'pad' : 'floor',
    size,
    front: 1,
    rear: 0,
    ports: {},
    parts: [{ id: key, part: 'body', center: [0, size[1] / 2, 0], size }, ...cells],
  } as unknown as PlacedUnit;
}

/** North is -z. The electrical room is 10 x 6 m, the hall south of it 10 x 8 m, the yard lies to the west. */
export const plan: RoomPlan = {
  rooms: [
    { id: 'elec', use: 'electrical', name: 'Electrical room', rect: [0, 0, 10, 6], floorY: 0, ceilingY: 4, outdoor: false },
    { id: 'hall', use: 'data-hall', name: 'Data hall', rect: [0, 6.2, 10, 14.2], floorY: 0.4, ceilingY: 4.4, outdoor: false },
    { id: 'yard', use: 'yard', name: 'Yard', rect: [-12, 0, -0.5, 10], floorY: 0, ceilingY: 0, outdoor: true },
  ],
  doors: [
    { at: [5, 6.1], width: 1.8, height: 2.1, along: 'x', between: ['elec', 'hall'], exit: false },
    { at: [0, 3], width: 1, height: 2.1, along: 'z', between: ['elec', null], exit: true },
  ],
  units: [
    unit(
      'SWG',
      'elec',
      [5, 0, 0.9],
      0,
      [3, 2.3, 1.5],
      [
        { id: 'BRK', part: 'cell', center: [-1, 1.4, 0.75], size: [0.8, 0.7, 0.05], normal: [0, 0, 1] },
        { id: 'BRK', part: 'nameplate', center: [-1, 1.8, 0.76], size: [0.2, 0.06, 0.01], normal: [0, 0, 1] },
      ],
    ),
    unit('RACK', 'hall', [5, 0.4, 11], Math.PI, [4, 2.2, 1.1]),
    unit('TX', 'yard', [-6, 0.15, 4], Math.PI / 2, [2, 1.8, 1.6], [], true),
  ],
  clear: [],
  routes: [
    {
      edge: 'e1',
      kind: 'tray',
      pts: [
        [4, 2.3, 0.9],
        [4, 3.2, 0.9],
        [4, 3.2, 5],
        [9, 3.2, 5],
      ],
    },
    {
      edge: 'e2',
      kind: 'tray',
      pts: [
        [6, 2.3, 0.9],
        [6, 3.2, 0.9],
        [6, 3.2, 5],
        [9, 3.2, 5],
      ],
    },
    {
      edge: 'e3',
      kind: 'underground',
      pts: [
        [-6, 0.15, 4],
        [-6, -0.6, 4],
        [1, -0.6, 4],
        [1, 2.6, 4],
        [4, 2.6, 4],
      ],
    },
  ],
  trays: [{ a: [4, 3.2, 5], b: [9, 3.2, 5], width: 0.6 }],
  bounds: [-12, 0, 10, 14.2],
  start: { eye: [8, 1.65, 4.5], at: [5, 1.4, 1.6] },
  notes: [],
} as RoomPlan;
