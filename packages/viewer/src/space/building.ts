/**
 * A loaded building model as a place to look at and walk through. There is no floor plan to read,
 * so storeys, walls and doors come from the boxes of its elements.
 */
import type { AnchorMap, RoomPlan } from '@openline3d/core';
import type { Building, BuildingElement } from '@openline3d/bim';
import { EYE } from '../camera/walk';
import type { Box2, Space } from './space';

const box = (e: BuildingElement): Box2 => ({ x0: e.center[0] - e.size[0] / 2, x1: e.center[0] + e.size[0] / 2, z0: e.center[2] - e.size[2] / 2, z1: e.center[2] + e.size[2] / 2 });
const isWall = (t: string) => /^IFC(WALL|CURTAINWALL|COLUMN)/i.test(t);
const isDoor = (t: string) => /^IFC(DOOR|OPENING)/i.test(t);
const isFloor = (t: string) => /^IFC(SLAB|SITE)/i.test(t);

/** A box without the part that a door takes out of it, along the longer side of the box. */
export function without(b: Box2, d: Box2): Box2[] {
  if (d.x1 <= b.x0 || d.x0 >= b.x1 || d.z1 <= b.z0 || d.z0 >= b.z1) return [b];
  const alongX = b.x1 - b.x0 >= b.z1 - b.z0;
  const out: Box2[] = alongX
    ? [
        { ...b, x1: d.x0 },
        { ...b, x0: d.x1 },
      ]
    : [
        { ...b, z1: d.z0 },
        { ...b, z0: d.z1 },
      ];
  return out.filter((q) => q.x1 - q.x0 > 0.01 && q.z1 - q.z0 > 0.01);
}

export function spaceOfBuilding(b: Pick<Building, 'elements' | 'bounds' | 'levels'>, anchors: AnchorMap): Space {
  const { min, max } = b.bounds;
  const list = Object.values(anchors);
  const levels = b.levels.length ? b.levels.map((l) => l.y).sort((p, q) => p - q) : [min[1]];
  /** the storey a height belongs to; a person's knee is above their own floor */
  const levelAt = (y: number) => levels.filter((l) => l <= y + 0.2).pop() ?? levels[0]!;
  const count = new Map<number, number>();
  for (const a of list) {
    const l = levelAt(a.center[1] - a.size[1] / 2 + 0.3);
    count.set(l, (count.get(l) ?? 0) + 1);
  }
  const ground = [...count].sort((p, q) => q[1] - p[1])[0]?.[0] ?? levels[0]!;
  const slabs = b.elements.filter((e) => isFloor(e.type)).map((e) => ({ ...box(e), top: e.center[1] + e.size[1] / 2 }));
  const onLevel = (e: BuildingElement) => e.center[1] - e.size[1] / 2 < ground + 1.4 && e.center[1] + e.size[1] / 2 > ground + 0.6;
  const doors = b.elements.filter((e) => isDoor(e.type) && onLevel(e)).map(box);
  const blockers: Box2[] = [];
  for (const e of b.elements) {
    // the box of a slanted wall says little about where it stands
    if (!isWall(e.type) || !onLevel(e) || e.turned) continue;
    let parts = [box(e)];
    for (const d of doors) parts = parts.flatMap((p) => without(p, d));
    blockers.push(...parts);
  }
  for (const a of list) {
    const flat: Box2 = { x0: a.center[0] - a.size[0] / 2, x1: a.center[0] + a.size[0] / 2, z0: a.center[2] - a.size[2] / 2, z1: a.center[2] + a.size[2] / 2, unit: a.host };
    if (a.center[1] - a.size[1] / 2 < ground + 1.6 && a.center[1] + a.size[1] / 2 > ground + 0.4) blockers.push(flat);
  }
  const bounds: Box2 = { x0: min[0], z0: min[2], x1: max[0], z1: max[2] };
  const first = list[0];
  const near = first
    ? ([first.center[0] + first.normal[0] * 5, ground + EYE, first.center[2] + first.normal[2] * 5] as const)
    : ([(min[0] + max[0]) / 2, ground + EYE, (min[2] + max[2]) / 2] as const);
  const plan: RoomPlan = {
    rooms: [],
    doors: [],
    units: [],
    clear: [],
    routes: [],
    trays: [],
    notes: [],
    bounds: [min[0], min[2], max[0], max[2]],
    start: { eye: [...near], at: first ? [first.center[0], ground + 1.4, first.center[2]] : [min[0], ground + 1.4, min[2]] },
  };
  return {
    plan,
    walls: [],
    fences: [],
    roofs: [],
    bollards: [],
    risers: [],
    blockers,
    bounds,
    ground,
    roomAt: () => null,
    room: () => null,
    floorAt: (x, z, y = ground + 1) => {
      let top = levelAt(y);
      for (const s of slabs) if (s.top > top && s.top <= y + 0.35 && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) top = s.top;
      return top;
    },
    roofAt: (x, z, y) => (x < min[0] || x > max[0] || z < min[2] || z > max[2] ? Infinity : (levels.find((l) => l > levelAt(y) + 1.8) ?? max[1]) - 0.35),
  };
}
