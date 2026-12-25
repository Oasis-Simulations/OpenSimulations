/**
 * Everything that can be pointed at, marked or flown to, in world space. The built room gives one
 * per `PartBox`; a loaded building gives one per anchor. Overlays, picking and cameras only know
 * targets, so they work the same on both.
 */
import type { AnchorMap, Model, RoomPlan, V3 } from '@openline3d/core';
import { toWorld, turn } from './space';

export interface Target {
  /** node or assembly */
  id: string;
  /** placed unit key, or the building element */
  host: string;
  part: string;
  /** stands for the whole unit */
  body: boolean;
  center: V3;
  /** width, height, depth in the target's own turned frame */
  size: V3;
  rotY: number;
  /** out of the face a person reads */
  normal: V3;
  room: string | null;
}

export function targetsOf(plan: RoomPlan): Target[] {
  return plan.units.flatMap((u) =>
    u.parts.map((p) => {
      const n = p.normal ?? ([0, 0, 1] as V3);
      return {
        id: p.id,
        host: u.key,
        part: p.part,
        body: p.part === 'body',
        center: toWorld(u, p.center),
        size: p.size,
        rotY: u.rotY,
        normal: turn(u.rotY, n),
        room: u.room,
      };
    }),
  );
}

export function targetsOfAnchors(anchors: AnchorMap, model: Model): Target[] {
  return Object.values(anchors).map((a) => {
    const rotY = Math.atan2(a.normal[0], a.normal[2]);
    // an anchor's size is along the world axes; turned a quarter, width and depth change places
    const quarter = Math.abs(Math.sin(rotY)) > 0.7;
    const info = model.nodes.get(a.id);
    return {
      id: a.id,
      host: a.host,
      part: info?.assembly && model.assemblies.has(info.assembly) && anchors[info.assembly] ? 'cell' : 'body',
      body: !(info?.assembly && anchors[info.assembly]),
      center: a.center,
      size: quarter ? [a.size[2], a.size[1], a.size[0]] : a.size,
      rotY,
      normal: a.normal,
      room: a.room ?? null,
    } satisfies Target;
  });
}

/** Small parts that name a thing but are not the thing. */
export const MINOR: ReadonlySet<string> = new Set(['nameplate', 'handle', 'label', 'controller', 'screen', 'meter']);
/** The best place to stand for: the cell of a device, the whole body of a unit. */
export function findTarget(targets: readonly Target[], id: string): Target | undefined {
  let best: Target | undefined;
  let score = -1;
  for (const t of targets) {
    if (t.id !== id) continue;
    const s = (MINOR.has(t.part) ? 0 : 1000) + Math.min(900, t.size[0] * t.size[1]);
    if (s > score) {
      score = s;
      best = t;
    }
  }
  return best;
}

export interface Hit {
  target: Target;
  distance: number;
}
/**
 * The target under a ray. The nearest unit wins; inside it the smallest part whose face looks at
 * the viewer wins over the body, so a click on a breaker door means that breaker.
 */
export function pick(targets: readonly Target[], o: V3, d: V3, far = Infinity): Hit | null {
  let host: string | null = null;
  let near = far;
  let hit: Target | null = null;
  for (const t of targets) {
    if (!t.body) continue;
    const k = rayBox(t, o, d, 0.01);
    if (k !== null && k < near) {
      near = k;
      host = t.host;
      hit = t;
    }
  }
  let area = Infinity;
  let at = near;
  for (const t of targets) {
    if (t.body || (host !== null && t.host !== host)) continue;
    if (t.normal[0] * d[0] + t.normal[1] * d[1] + t.normal[2] * d[2] >= 0) continue;
    const k = rayBox(t, o, d, 0.015);
    // a part sits at or just behind the face of its body, or stands a little proud of it
    if (k === null || k > (host === null ? far : near + 0.45)) continue;
    const a = t.size[0] * t.size[1];
    if (host === null ? k < at : a < area) {
      area = a;
      at = k;
      hit = t;
    }
  }
  return hit ? { target: hit, distance: Math.min(at, near) } : null;
}

/** Distance along the ray to a turned box, or null. */
export function rayBox(t: Pick<Target, 'center' | 'size' | 'rotY'>, o: V3, d: V3, pad = 0): number | null {
  const c = Math.cos(t.rotY);
  const s = Math.sin(t.rotY);
  const px = o[0] - t.center[0];
  const pz = o[2] - t.center[2];
  let t0 = 0;
  let t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const p = i === 0 ? px * c - pz * s : i === 1 ? o[1] - t.center[1] : px * s + pz * c;
    const v = i === 0 ? d[0] * c - d[2] * s : i === 1 ? d[1] : d[0] * s + d[2] * c;
    const h = t.size[i]! / 2 + pad;
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(p) > h) return null;
      continue;
    }
    const a = (-h - p) / v;
    const b = (h - p) / v;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return null;
  }
  return t0;
}
