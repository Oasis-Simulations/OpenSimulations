import type { LoadKind, Model, NodeType } from '@openline3d/core';

type Kind = NodeType | LoadKind | 'lineup';

export interface Unit {
  id: string;
  tag: string;
  kind: Kind;
  side: string;
  ids: string[];
  cells: string[];
  depth: number;
  x: number;
  z: number;
  width: number;
  height: number;
  length: number;
  row: number;
}

export interface Plan {
  units: Unit[];
  byId: Map<string, Unit>;
  width: number;
  length: number;
}

function size(kind: Kind, cells: number): [number, number, number] {
  switch (kind) {
    case 'lineup': return [Math.max(2, Math.ceil(cells / 2)) * .85, 2.25, 1.04];
    case 'utility': return [1.65, 2.15, 1.25];
    case 'transformer': return [2.05, 1.83, 1.48];
    case 'generator': return [3.96, 1.95, 1.56];
    case 'chiller': return [2.68, 1.64, 1.48];
    case 'motor':
    case 'pump': return [1.8, 1.12, 1.06];
    case 'crah': return [1.8, 2.1, 1.15];
    case 'rack-row': return [4.12, 2.16, 1.25];
    case 'ups': return [1.8, 2.02, 1.04];
    case 'battery': return [1.48, 1.93, 1.1];
    case 'pdu': return [1.34, 1.84, 1];
    case 'breaker':
    case 'fuse':
    case 'switch': return [.78, 1.56, .56];
    default: return [1.06, 1.85, .77];
  }
}

const span = (u: Unit) => u.width + .7;
const sum = (units: Unit[]) => units.reduce((s, u) => s + span(u), 0);

// Keep each lineup intact. Place the two sides across a shared service aisle when
// the drawing identifies two independent systems. The common loads get their own row.
export function floorPlan(model: Model): Plan {
  const units: Unit[] = [];
  const byId = new Map<string, Unit>();
  function add(id: string, tag: string, kind: Kind, ids: string[], cells: string[], side: string) {
    const [width, height, length] = size(kind, cells.length);
    const depth = Math.min(...ids.map(i => model.nodes.get(i)!.depth));
    const unit = { id, tag, ids, cells, kind, side, depth, width, height, length, x: 0, z: 0, row: 0 };
    units.push(unit);
    for (const key of [id, ...ids]) byId.set(key, unit);
  }
  const groups = new Map<string, string[]>();
  for (const [id, n] of model.nodes) {
    const home = n.node.in ?? n.assembly;
    if (home && model.assemblies.has(home)) {
      if (!groups.has(home)) groups.set(home, []);
      groups.get(home)!.push(id);
    } else {
      add(id, n.tag, n.node.load ?? n.node.type, [id], [], n.side ?? '');
    }
  }
  for (const [id, ids] of groups) {
    const a = model.assemblies.get(id)!;
    const cells = ids.filter(i => model.nodes.get(i)!.node.type !== 'bus');
    add(id, a.tag, 'lineup', ids, cells, a.side ?? model.nodes.get(ids[0])!.side ?? '');
  }

  const sides = Array.from(new Set(units.map(u => u.side).filter(Boolean))).sort();
  const paired = sides.length === 2 && units.filter(u => u.side).length > units.length * .6;
  const rows: Unit[][] = [];
  const racks = units.filter(u => u.kind === 'rack-row');
  const gear = units.filter(u => u.kind !== 'rack-row');
  // A short circuit depth puts sources at the back and distribution near the front.
  const rank = (u: Unit) => u.kind === 'battery' ? 6 : u.depth;
  const target = Math.max(6, Math.sqrt(sum(units) * 3.8));
  function split(items: Unit[], max: number): Unit[][] {
    const lines: Unit[][] = [];
    let remaining = sum(items);
    let count = Math.max(1, Math.round(remaining / max));
    let width = 0;
    let line: Unit[] = [];
    for (const u of items.sort((a,b) => rank(a) - rank(b))) {
      if (count > 1 && width > 0 && width + span(u) * .5 > remaining / count) {
        lines.push(line);
        remaining -= width;
        count--;
        line = [];
        width = 0;
      }
      line.push(u);
      width += span(u);
    }
    if (line.length) lines.push(line);
    return lines;
  }
  if (paired) {
    const [left, right] = sides.map(side => split(gear.filter(u => u.side === side), target / 2));
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      rows.push([...(left[i] ?? []), ...(right[i] ?? []).reverse()]);
    }
    rows.push(...split(gear.filter(u => !u.side), target));
  } else rows.push(...split(gear, target));
  rows.push(...split(racks, target));

  let z = 1.04;
  let width = 5;
  rows.forEach((line, row) => {
    const depth = Math.max(...line.map(u => u.length));
    const aisle = paired && line.some(u => u.side === sides[0]) && line.some(u => u.side === sides[1]);
    const w = sum(line) + (aisle ? 1.12 : 0);
    let x = -w / 2;
    width = Math.max(width, w + 1.42);
    for (const [i, u] of line.entries()) {
      if (aisle && i > 0 && u.side !== line[i-1].side) x += 1.12;
      u.row = row;
      u.x = x + span(u) / 2;
      u.z = z + depth / 2;
      x += span(u);
    }
    z += depth + 2.24;
  });
  const length = Math.max(5, z - .74);
  for (const u of units) u.z -= length / 2;
  return { units, byId, width, length };
}
