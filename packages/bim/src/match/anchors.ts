import * as THREE from 'three';
import type { AnchorMap, PlacedUnit, RoomPlan, V3 } from '@openline3d/core';
import type { Building, BuildingElement, TagMatch } from '../types';

/** Free space beyond this does not make a side any better to stand in front of. */
const ENOUGH = 2.5;

/** A box that may be turned about +y. Its own x runs along `x`, its own z along `z`. */
interface Frame {
  center: V3;
  /** size along x, up and z */
  size: V3;
  x: V3;
  z: V3;
}

/**
 * Where each matched node and assembly is in the building. With a `plan`, a lineup's box is split
 * into cells in the order of the lineup's sections, so that each device has a place of its own.
 */
export function anchorsOf(building: Building, matches: readonly TagMatch[], plan?: RoomPlan): AnchorMap {
  const byId = new Map(building.elements.map((e) => [e.id, e]));
  const unitOf = new Map<string, PlacedUnit>();
  for (const u of plan?.units ?? []) for (const id of [u.key, u.assembly, ...u.ids]) if (id && !unitOf.has(id)) unitOf.set(id, u);
  building.object.updateMatrixWorld(true);

  const fronts = new Map<string, V3>();
  const out: AnchorMap = {};
  for (const m of matches) {
    const e = byId.get(m.element);
    if (!e) continue;
    const unit = unitOf.get(m.id);
    let normal = fronts.get(e.id);
    if (!normal) fronts.set(e.id, (normal = frontOf(building, e, byId, unit)));
    const base = { id: m.id, normal, host: e.id, ...(e.level ? { room: e.level } : {}), confirmed: m.confirmed ?? false };
    const cell = m.via && unit ? cellOf(unit, m.id) : null;
    if (cell) {
      const f = faceFrame(frameOf(e), normal);
      out[m.id] = { ...base, ...boxOf(part(f, cell.center, cell.size)) };
    } else out[m.id] = { ...base, center: [...e.center], size: [...e.size] };
  }
  return out;
}

function frameOf(e: BuildingElement): Frame {
  const t = e.turned;
  if (!t) return { center: e.center, size: e.size, x: [1, 0, 0], z: [0, 0, 1] };
  const [c, s] = [Math.cos(t.rotY), Math.sin(t.rotY)];
  return { center: t.center, size: t.size, x: [c, 0, -s], z: [s, 0, c] };
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[2] * b[2];
const neg = (a: V3): V3 => [-a[0] || 0, 0, -a[2] || 0];

/** The same box with its z axis out of the front. */
function faceFrame(f: Frame, normal: V3): Frame {
  if (Math.abs(dot(f.z, normal)) >= Math.abs(dot(f.x, normal))) return dot(f.z, normal) >= 0 ? f : { ...f, x: neg(f.x), z: neg(f.z) };
  const size: V3 = [f.size[2], f.size[1], f.size[0]];
  return dot(f.x, normal) >= 0 ? { ...f, size, x: neg(f.z), z: f.x } : { ...f, size, x: f.z, z: neg(f.x) };
}

/** Part of a box. `center` and `size` are fractions of it, with (0.5, 0.5, 0.5) in the middle. */
function part(f: Frame, center: V3, size: V3): Frame {
  const d = [0, 1, 2].map((k) => (center[k]! - 0.5) * f.size[k]!) as V3;
  return {
    ...f,
    center: [f.center[0] + f.x[0] * d[0] + f.z[0] * d[2], f.center[1] + d[1], f.center[2] + f.x[2] * d[0] + f.z[2] * d[2]],
    size: [size[0] * f.size[0], size[1] * f.size[1], size[2] * f.size[2]],
  };
}
function boxOf(f: Frame): { center: V3; size: V3 } {
  return {
    center: f.center,
    size: [Math.abs(f.x[0]) * f.size[0] + Math.abs(f.z[0]) * f.size[2], f.size[1], Math.abs(f.x[2]) * f.size[0] + Math.abs(f.z[2]) * f.size[2]],
  };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** The place of a device in its lineup, as fractions of the lineup's box, seen from the front. */
function cellOf(unit: PlacedUnit, id: string): { center: V3; size: V3 } | null {
  const [w, h] = unit.size;
  const box = (x0: number, x1: number, y0: number, y1: number): { center: V3; size: V3 } => ({
    center: [(x0 + x1) / 2, (y0 + y1) / 2, 0.5],
    size: [x1 - x0, y1 - y0, 1],
  });
  const total = unit.sections?.reduce((s, x) => s + x.width, 0) ?? 0;
  let x = 0;
  for (const s of unit.sections ?? []) {
    const c = s.cells.find((k) => k.id === id);
    if (c && total > 0) return box(clamp(x / total), clamp((x + s.width) / total), clamp(c.y0 / h), clamp(c.y1 / h));
    x += s.width;
  }
  const p = unit.parts.find((k) => k.id === id && k.part === 'cell') ?? unit.parts.find((k) => k.id === id && k.part !== 'body');
  if (!p) return null;
  const at = (k: 0 | 1, size: number, low: number): [number, number] => [clamp((p.center[k] - p.size[k] / 2 - low) / size), clamp((p.center[k] + p.size[k] / 2 - low) / size)];
  const [x0, x1] = at(0, w, -w / 2);
  const [y0, y1] = at(1, h, 0);
  return x1 > x0 && y1 > y0 ? box(x0, x1, y0, y1) : null;
}

/**
 * The side a person stands in front of. A file that states its front is believed. Otherwise each upright side is measured for free space; the direction
 * the element's own frame faces and the long side decide when the space does not.
 */
function frontOf(building: Building, e: BuildingElement, byId: Map<string, BuildingElement>, unit?: PlacedUnit): V3 {
  if (e.front && e.frontKnown) return [e.front[0] || 0, 0, e.front[2] || 0];
  const f = frameOf(e);
  const own = (x: BuildingElement | null | undefined) => {
    for (let k = x, guard = 0; k && guard < 16; k = k.parent ? byId.get(k.parent) : null, guard++) if (k.id === e.id) return true;
    return false;
  };
  const wide = f.size[0] >= f.size[2];
  // a generator is long, and people stand at its narrow end: the unit knows which side is its front
  const longFront = unit ? unit.size[0] >= unit.size[2] : true;
  const square = Math.abs(f.size[0] - f.size[2]) < 0.1 * Math.max(f.size[0], f.size[2]);
  const ray = new THREE.Raycaster();
  let best: V3 = f.z;
  let top = -Infinity;
  for (const [axis, sign] of [
    ['z', 1],
    ['z', -1],
    ['x', 1],
    ['x', -1],
  ] as const) {
    const dir = sign > 0 ? f[axis] : neg(f[axis]);
    const along = axis === 'z' ? f.x : f.z;
    const reach = (axis === 'z' ? f.size[2] : f.size[0]) / 2;
    const half = (axis === 'z' ? f.size[0] : f.size[2]) / 2;
    const low = f.center[1] - f.size[1] / 2;
    let free = 0;
    for (const s of [-0.6, 0, 0.6]) {
      const y = low + Math.min(1.2, f.size[1] / 2);
      ray.set(new THREE.Vector3(f.center[0] + along[0] * half * s, y, f.center[2] + along[2] * half * s), new THREE.Vector3(...dir));
      ray.near = 0;
      ray.far = reach + ENOUGH;
      const hit = ray.intersectObject(building.object, true).find((h) => !own(building.elementAt(h)));
      free += Math.min(ENOUGH, Math.max(0, (hit?.distance ?? Infinity) - reach)) / 3;
    }
    const isLong = square || (axis === 'z') === wide;
    const score = free + (isLong === longFront || square ? 1 : 0) + (e.front ? Math.max(0, dot(e.front, dir)) * 1.2 : 0) - (free < 0.6 ? 1.5 : 0);
    if (score > top + 1e-6) {
      top = score;
      best = dir;
    }
  }
  return [best[0] || 0, 0, best[2] || 0];
}
