/** Checks on a room plan that hold for every one-line. Each returns what is wrong, as text. */
import { isLot, isRoof } from '../src/index';
import { type Catalog, type Door, type Model, type PlacedUnit, type RoomPlan, type V3 } from '@openline3d/core';
import { makeItems } from '../src/room/items';

export type Rect = [number, number, number, number];
const EPS = 0.004;

export function box(u: PlacedUnit): Rect {
  const c = Math.abs(Math.cos(u.rotY));
  const s = Math.abs(Math.sin(u.rotY));
  const w = u.size[0] * c + u.size[2] * s;
  const d = u.size[0] * s + u.size[2] * c;
  return [u.pos[0] - w / 2, u.pos[2] - d / 2, u.pos[0] + w / 2, u.pos[2] + d / 2];
}
const hit = (a: Rect, b: Rect, e = EPS) => a[0] < b[2] - e && b[0] < a[2] - e && a[1] < b[3] - e && b[1] < a[3] - e;
/** What stands on the roof is over the heads of the people below, and in nobody's way there. */
const below = (p: RoomPlan) => {
  const up = new Set(p.rooms.filter(isRoof).map((r) => r.id));
  return p.units.filter((u) => !up.has(u.room));
};
const inside = (a: Rect, b: Rect, m = 0) => a[0] >= b[0] + m - EPS && a[1] >= b[1] + m - EPS && a[2] <= b[2] - m + EPS && a[3] <= b[3] - m + EPS;

/** Free space a unit asks for behind and beside itself, in metres. */
export type Clearances = ReadonlyMap<string, { rear: number; side: number }>;
export const clearancesOf = (m: Model, catalog: Catalog): Clearances => new Map(makeItems(m, catalog).map((it) => [it.key, it.spec.clearance]));

/** The space behind and beside every unit, of every kind, is as large as the unit asks for. */
export function checkClearance(p: RoomPlan, need: Clearances): string[] {
  const out: string[] = [];
  const rooms = new Map(p.rooms.map((r) => [r.id, r]));
  for (const u of p.units) {
    const { rear, side } = need.get(u.key)!;
    const room = rooms.get(u.room)!;
    const part = (at: V3, w: number, d: number) => box({ ...u, pos: toWorld(u, at), size: [w, 1, d] });
    const [w, , d] = u.size;
    for (const [face, r] of [
      ['behind', part([0, 0, -(d + rear) / 2], w, rear)],
      ['left of', part([-(w + side) / 2, 0, 0], side, d)],
      ['right of', part([(w + side) / 2, 0, 0], side, d)],
    ] as const) {
      const deep = face === 'behind' ? rear : side;
      if (deep <= 0) continue;
      if (!inside(r, room.rect, room.outdoor ? 0 : 0.1)) out.push(`less than ${deep} m to the wall ${face} ${u.key}`);
      for (const o of p.units) if (o !== u && hit(r, box(o)) && Math.abs(o.pos[1] - u.pos[1]) < 2) out.push(`${o.key} stands less than ${deep} m ${face} ${u.key}`);
    }
  }
  return out;
}

export function checkSpace(p: RoomPlan, need: Clearances = new Map()): string[] {
  const out: string[] = [];
  const rear = new Map([...need].map(([k, c]) => [k, c.rear]));
  const boxes = p.units.map((u) => ({ u, r: box(u) }));
  const rooms = new Map(p.rooms.map((r) => [r.id, r]));
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) if (hit(a.r, b.r) && Math.abs(a.u.pos[1] - b.u.pos[1]) < 2) out.push(`${a.u.key} overlaps ${b.u.key}`);
    const room = rooms.get(a.u.room);
    if (!room) out.push(`${a.u.key} has no room`);
    else {
      if (!inside(a.r, room.rect, room.outdoor ? 0.5 : 0.1)) out.push(`${a.u.key} is not inside ${room.id}`);
      if (!room.outdoor && a.u.size[1] > room.ceilingY) out.push(`${a.u.key} is taller than its room`);
      if (room.outdoor && !isRoof(room) && a.u.siting === 'wall') out.push(`${a.u.key} hangs on a wall outdoors`);
      if (Math.abs(a.u.pos[1] - room.floorY) > EPS) out.push(`${a.u.key} does not stand on the floor of ${room.id}`);
    }
  });
  for (const c of p.clear) {
    const mine = p.units.find((u) => u.key === c.unit)!;
    for (const b of boxes) if (hit(c.rect, b.r) && Math.abs(b.u.pos[1] - mine.pos[1]) < 2) out.push(`${b.u.key} stands in the ${c.face} working space of ${c.unit}`);
    const room = rooms.get(mine.room)!;
    if (!inside(c.rect, room.rect, room.outdoor ? 0 : 0.1)) out.push(`the ${c.face} working space of ${c.unit} leaves ${room.id}`);
    if (!c.rule) out.push(`no rule for ${c.unit}`);
  }
  for (const { u, r } of boxes) {
    if (u.siting !== 'wall' || rooms.get(u.room)?.outdoor) continue;
    const room = rooms.get(u.room)!.rect;
    const back = Math.min(...[r[0] - room[0], r[1] - room[1], room[2] - r[2], room[3] - r[3]].map((v) => Math.abs(v - 0.1)));
    // it hangs on the wall, or as far before it as it asks for
    if (back > (rear.get(u.key) ?? 0) + EPS) out.push(`${u.key} does not touch a wall`);
  }
  p.rooms.forEach((a, i) => {
    for (const b of p.rooms.slice(i + 1)) if (hit(a.rect, b.rect) && isRoof(a) === isRoof(b)) out.push(`${a.id} overlaps ${b.id}`);
    if (isRoof(a)) for (const b of p.rooms) if (!b.outdoor && a.floorY < b.ceilingY + 0.3) out.push(`the roof lies under the ceiling of ${b.id}`);
    if (!a.outdoor && (a.ceilingY < 3.6 - EPS || a.ceilingY > 7)) out.push(`${a.id} has a ceiling of ${a.ceilingY}`);
  });
  if (new Set(p.rooms.map((r) => r.id)).size !== p.rooms.length) out.push('two rooms share an id');
  return out;
}

export function checkUnits(p: RoomPlan, m: Model): string[] {
  const ids = p.units.flatMap((u) => u.ids).sort();
  return JSON.stringify(ids) === JSON.stringify([...m.nodes.keys()].sort()) ? [] : ['units do not cover the nodes once each'];
}

function onEdge(d: Door, r: Rect) {
  return d.along === 'x'
    ? (Math.abs(d.at[1] - r[1]) < EPS || Math.abs(d.at[1] - r[3]) < EPS) && d.at[0] - d.width / 2 > r[0] && d.at[0] + d.width / 2 < r[2]
    : (Math.abs(d.at[0] - r[0]) < EPS || Math.abs(d.at[0] - r[2]) < EPS) && d.at[1] - d.width / 2 > r[1] && d.at[1] + d.width / 2 < r[3];
}

export function checkDoors(p: RoomPlan): string[] {
  const out: string[] = [];
  const rooms = new Map(p.rooms.map((r) => [r.id, r]));
  for (const d of p.doors) {
    const name = d.between.map((b) => b ?? 'outdoors').join(' to ');
    if (d.height < 2) out.push(`door ${name} is low`);
    if (d.between[0] === d.between[1]) out.push(`door ${name} goes nowhere`);
    for (const id of d.between) if (id && !onEdge(d, rooms.get(id)!.rect)) out.push(`door ${name} is not in the wall of ${id}`);
    const before = (deep: number): Rect =>
      d.along === 'x'
        ? [d.at[0] - d.width / 2, d.at[1] - deep, d.at[0] + d.width / 2, d.at[1] + deep]
        : [d.at[0] - deep, d.at[1] - d.width / 2, d.at[0] + deep, d.at[1] + d.width / 2];
    const land = before(0.9);
    // over the full width of the door the way goes straight on: 1.83 m, whatever side a person comes from
    for (const u of below(p)) if (hit(before(1.83), box(u))) out.push(`${u.key} stands in the way of door ${name}`);
    if (d.between.includes(null)) for (const r of p.rooms) if (!isRoof(r) && !d.between.includes(r.id) && hit(land, r.rect, 0.01)) out.push(`door ${name} opens into ${r.id}`);
  }
  for (const r of p.rooms) if (!isRoof(r) && !isLot(r) && !p.doors.some((d) => d.between.includes(r.id))) out.push(`${r.id} has no door`);
  return out;
}

const STEP = 0.1;
const HALF = 0.3;

/** Walk the floor with a person 0.6 m wide, from the start point, through doors only. */
export function checkWalk(p: RoomPlan): string[] {
  const [x0, z0, x1, z1] = p.bounds;
  const nx = Math.ceil((x1 - x0) / STEP);
  const nz = Math.ceil((z1 - z0) / STEP);
  const shut = new Uint8Array(nx * nz);
  const fill = (r: Rect) => {
    const i0 = Math.max(0, Math.ceil((r[0] - HALF - x0) / STEP - 0.5 + 1e-6));
    const i1 = Math.min(nx - 1, Math.floor((r[2] + HALF - x0) / STEP - 0.5 - 1e-6));
    const j0 = Math.max(0, Math.ceil((r[1] - HALF - z0) / STEP - 0.5 + 1e-6));
    const j1 = Math.min(nz - 1, Math.floor((r[3] + HALF - z0) / STEP - 0.5 - 1e-6));
    for (let j = j0; j <= j1; j++) shut.fill(1, j * nx + i0, j * nx + i1 + 1);
  };
  for (const u of below(p)) fill(box(u));
  for (const r of p.rooms) {
    if (isRoof(r) || isLot(r)) continue;
    const t = r.outdoor ? 0.03 : 0.1;
    const [a, b, c, d] = r.rect;
    for (const [along, at, from, to] of [
      ['x', b, a, c],
      ['x', d, a, c],
      ['z', a, b, d],
      ['z', c, b, d],
    ] as const) {
      const holes = p.doors
        .filter((q) => q.along === along && Math.abs((along === 'x' ? q.at[1] : q.at[0]) - at) < EPS)
        .map((q): [number, number] => [(along === 'x' ? q.at[0] : q.at[1]) - q.width / 2, (along === 'x' ? q.at[0] : q.at[1]) + q.width / 2]);
      let s = from - t;
      for (const [h0, h1] of holes.filter((h) => h[1] > from && h[0] < to).sort((p1, q1) => p1[0] - q1[0])) {
        fill(along === 'x' ? [s, at - t, h0, at + t] : [at - t, s, at + t, h0]);
        s = h1;
      }
      fill(along === 'x' ? [s, at - t, to + t, at + t] : [at - t, s, at + t, to + t]);
    }
  }
  const cell = (x: number, z: number) => Math.floor((z - z0) / STEP) * nx + Math.floor((x - x0) / STEP);
  const seen = new Uint8Array(nx * nz);
  const s = cell(p.start.eye[0], p.start.eye[2]);
  if (shut[s]) return [`the start is not on free floor (${p.start.eye.join(', ')})`];
  const queue = [s];
  seen[s] = 1;
  while (queue.length) {
    const c = queue.pop()!;
    const i = c % nx;
    for (const n of [i ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, c - nx, c + nx])
      if (n >= 0 && n < seen.length && !seen[n] && !shut[n]) {
        seen[n] = 1;
        queue.push(n);
      }
  }
  const reached = (r: Rect) => {
    for (let x = r[0] + STEP / 2; x < r[2]; x += STEP / 2) for (let z = r[1] + STEP / 2; z < r[3]; z += STEP / 2) if (seen[cell(x, z)]) return true;
    return false;
  };
  const out: string[] = [];
  const ground = new Set(below(p).map((u) => u.key));
  for (const c of p.clear) if (ground.has(c.unit) && !reached(c.rect)) out.push(`nobody can walk to the ${c.face} of ${c.unit}`);
  for (const u of p.units) if (!p.clear.some((c) => c.unit === u.key && c.face === 'front')) out.push(`${u.key} has no working space`);
  for (const d of p.doors)
    if (!reached([d.at[0] - 0.1, d.at[1] - 0.1, d.at[0] + 0.1, d.at[1] + 0.1])) out.push(`nobody can walk through door ${d.between.map((b) => b ?? 'outdoors').join(' to ')}`);
  for (const r of p.rooms) if (!isRoof(r) && !reached(r.rect)) out.push(`nobody can walk into ${r.id}`);
  return out;
}

const toWorld = (u: PlacedUnit, v: V3): V3 => {
  const c = Math.cos(u.rotY);
  const s = Math.sin(u.rotY);
  return [u.pos[0] + v[0] * c + v[2] * s, u.pos[1] + v[1], u.pos[2] - v[0] * s + v[2] * c];
};

export function checkRoutes(p: RoomPlan, m: Model): string[] {
  const out: string[] = [];
  const unitOf = new Map(p.units.flatMap((u) => u.ids.map((id) => [id, u] as const)));
  const boxes = p.units.map((u) => ({ u, r: box(u) }));
  if (p.routes.length !== m.edges.size) out.push(`${p.routes.length} routes for ${m.edges.size} connections`);
  for (const r of p.routes) {
    const e = m.edges.get(r.edge)!;
    const a = unitOf.get(e.from)!;
    const b = unitOf.get(e.to)!;
    const near = (u: PlacedUnit, id: string, end: 'line' | 'load', q: V3) =>
      u.ports.some((x) => x.id === id && x.end === end && Math.hypot(...toWorld(u, x.at).map((v, k) => v - q[k]!)) < 0.005);
    if (!near(a, e.from, 'load', r.pts[0]!)) out.push(`route ${r.edge} does not start at a load port of ${e.from}`);
    if (!near(b, e.to, 'line', r.pts[r.pts.length - 1]!)) out.push(`route ${r.edge} does not end at a line port of ${e.to}`);
    if ((r.kind === 'internal') !== (a === b)) out.push(`route ${r.edge} is ${r.kind}`);
    if (r.kind === 'internal') continue;
    const deck = Math.max(0, ...p.rooms.filter(isRoof).map((q) => q.floorY));
    for (let i = 1; i < r.pts.length; i++) {
      const s = r.pts[i - 1]!;
      const t = r.pts[i]!;
      if ([0, 1, 2].filter((k) => Math.abs(s[k]! - t[k]!) > 0.002).length > 1) out.push(`route ${r.edge} has a slanted run`);
      const seg: Rect = [Math.min(s[0], t[0]), Math.min(s[2], t[2]), Math.max(s[0], t[0]), Math.max(s[2], t[2])];
      const lo = Math.min(s[1], t[1]);
      const hi = Math.max(s[1], t[1]);
      for (const { u, r: q } of boxes) {
        if (hi < u.pos[1] + 0.001 || lo > u.pos[1] + u.size[1] - 0.001) continue;
        // a port may sit in the bottom of its own unit
        if ((u === a || u === b) && hi < u.pos[1] + 0.6) continue;
        const grown: Rect = [seg[0] - 1e-6, seg[1] - 1e-6, seg[2] + 1e-6, seg[3] + 1e-6];
        if (hit(grown, q, 0.002)) out.push(`route ${r.edge} runs through ${u.key}`);
      }
      // through a wall: square to it, clear of door openings and corners
      if (hi > 0 && Math.abs(s[1] - t[1]) < 0.002 && !(deck && lo > deck))
        for (const room of p.rooms) {
          if (room.outdoor) continue;
          const [x0, z0, x1, z1] = room.rect;
          const alongX = Math.abs(s[2] - t[2]) < 0.002;
          const walls = alongX ? [x0, x1] : [z0, z1];
          const at = alongX ? s[2] : s[0];
          const [w0, w1] = alongX ? [z0, z1] : [x0, x1];
          const own = alongX ? [z0, z1] : [x0, x1];
          for (const w of walls) {
            const [from, to] = alongX ? [seg[0], seg[2]] : [seg[1], seg[3]];
            if (from < w - 0.05 && to > w + 0.05 && at > w0 + 0.001 && at < w1 - 0.001) {
              if (at < w0 + 0.1 || at > w1 - 0.1) out.push(`route ${r.edge} meets a corner of ${room.id}`);
              if (lo < 2.1) out.push(`route ${r.edge} passes a wall of ${room.id} at ${lo} m`);
            }
          }
          const [r0, r1] = alongX ? [x0, x1] : [z0, z1];
          const [q0, q1] = alongX ? [seg[0], seg[2]] : [seg[1], seg[3]];
          if (own.some((w) => Math.abs(w - at) < 0.09) && Math.min(q1, r1) - Math.max(q0, r0) > 0.3) out.push(`route ${r.edge} runs inside a wall of ${room.id}`);
        }
    }
  }
  for (const [i, t] of p.trays.entries()) {
    if (t.a[1] < 2.1) out.push('a tray hangs too low');
    if (t.a[0] === t.b[0] && t.a[2] === t.b[2]) out.push('a tray has no length');
    for (const u of p.trays.slice(i + 1)) {
      const same = (k: 0 | 2) =>
        t.a[k] === t.b[k] &&
        u.a[k] === u.b[k] &&
        Math.abs(t.a[k] - u.a[k]) < 0.01 &&
        t.a[1] === u.a[1] &&
        Math.min(t.b[2 - k]!, u.b[2 - k]!) - Math.max(t.a[2 - k]!, u.a[2 - k]!) > 0.05;
      if (same(0) || same(2)) out.push(`two trays in one place at ${t.a.join(', ')}`);
    }
    for (const r of p.rooms)
      if (!r.outdoor && r.ceilingY < t.a[1] + 0.2 && hit(r.rect, [t.a[0] - 0.01, t.a[2] - 0.01, t.b[0] + 0.01, t.b[2] + 0.01])) out.push(`a tray is above the ceiling of ${r.id}`);
  }
  return out;
}
