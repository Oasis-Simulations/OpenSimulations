/**
 * Where the tag of the selected item goes. It may hide a blank sheet of steel, but never a nameplate,
 * a handle or a screen, and it never lies on another device: a person who reads "MD3-A" there would
 * take the wrong breaker for MD3-A. So it sits inside the brackets of its own device where there is
 * room, and else beside the gear with a line that leads to the device.
 *
 * The tag of any other device stands on the blank part of its own cell, or, when it has something to say
 * that nobody may miss, off the lineup with a line. Else it is left out: over the cell it would lie on the
 * breaker above, and its state would be read as the state of that one. Pure.
 */
import type { V3 } from '@openline3d/core';
import type { Target } from '../space/targets';

/** left, top, right, bottom in pixels */
export type Rect = readonly [number, number, number, number];
/** a point of the room in the pane, or null behind the camera */
export type Project = (p: V3) => readonly [number, number] | null;

/** Parts a person reads or uses: a tag never lies over them. */
export const READ: ReadonlySet<string> = new Set(['nameplate', 'label', 'controller', 'screen', 'meter', 'handle', 'panel']);

export interface Around {
  /** the item itself */
  own: Rect;
  body: boolean;
  /** its plates, handles and screens */
  mine: Rect[];
  /** the same of everything else in the picture */
  read: Rect[];
  /** faces of the other devices */
  cells: Rect[];
  /** what stands on its own door besides, such as a relay and its lamps; missing when nobody looked */
  busy?: Rect[];
  pane: { width: number; height: number };
}
export interface Spot {
  /** top left corner */
  x: number;
  y: number;
  /** it stands off its item, so a line has to lead there */
  lead: boolean;
}

const area = (a: Rect, b: Rect) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(Math.max(a, b), n));

/** The outline of a part in the pane: its front face, or the whole box of a unit. */
export function outlineOf(t: Pick<Target, 'center' | 'size' | 'rotY' | 'normal'>, deep: boolean, project: Project): Rect | null {
  const [c, s] = [Math.cos(t.rotY), Math.sin(t.rotY)];
  const front = t.normal[0] * s + t.normal[2] * c < -0.5 ? -0.5 : 0.5;
  const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const a of [-0.5, 0.5])
    for (const b of [-0.5, 0.5])
      for (const f of deep ? [-0.5, 0.5] : [front]) {
        const [x, z] = [a * t.size[0], f * t.size[2]];
        const p = project([t.center[0] + x * c + z * s, t.center[1] + b * t.size[1], t.center[2] - x * s + z * c]);
        if (!p) return null;
        out[0] = Math.min(out[0], p[0]);
        out[1] = Math.min(out[1], p[1]);
        out[2] = Math.max(out[2], p[0]);
        out[3] = Math.max(out[3], p[1]);
      }
  return out;
}

type Corner = readonly [number, number];
/** The front face in the pane as it is seen, corner by corner, the first one at the lower left. */
export type Quad = readonly [Corner, Corner, Corner, Corner];
type Face = Pick<Target, 'center' | 'size' | 'rotY' | 'normal'>;
/** A point of the front face: `u` and `v` are shares of its width and height from the middle. */
export function onFace(t: Face, u: number, v: number): V3 {
  const [c, s] = [Math.cos(t.rotY), Math.sin(t.rotY)];
  const f = t.normal[0] * s + t.normal[2] * c < -0.5 ? -0.5 : 0.5;
  const [x, z] = [u * t.size[0], f * t.size[2]];
  return [t.center[0] + x * c + z * s, t.center[1] + v * t.size[1], t.center[2] - x * s + z * c];
}
export function faceOf(t: Face, project: Project): Quad | null {
  const q = [project(onFace(t, -0.5, -0.5)), project(onFace(t, 0.5, -0.5)), project(onFace(t, 0.5, 0.5)), project(onFace(t, -0.5, 0.5))];
  return q.every((p) => p !== null) ? (q as unknown as Quad) : null;
}
/** Does a point of the pane lie in the outline of a face? */
export function within(q: Quad, x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [q[i]!, q[(i + 1) % 4]!];
    const k = Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]));
    if (k && sign && k !== sign) return false;
    if (k) sign = k;
  }
  return sign !== 0;
}
/** Does the face look at the eye? */
export const facing = (t: Face, eye: V3) => (t.center[0] - eye[0]) * t.normal[0] + (t.center[1] - eye[1]) * t.normal[1] + (t.center[2] - eye[2]) * t.normal[2] < 0;
/** The device of somebody else that a point of the pane lies on: `cells` without the item itself. */
export const cellAt = (x: number, y: number, cells: readonly Target[], eye: V3, project: Project): Target | undefined =>
  cells.find((c) => {
    const q = facing(c, eye) ? faceOf(c, project) : null;
    return !!q && within(q, x, y);
  });

export interface Seat {
  /** where on its cell the tag stands, so that it stays there while the camera moves */
  u: number;
  v: number;
  /** the middle of the tag in the pane */
  x: number;
  y: number;
}
const across = [0, 0.08, -0.08, 0.16, -0.16, 0.24, -0.24, 0.32, -0.32, 0.4, -0.4, 0.44, -0.44];
const updown = [0, -0.12, 0.12, -0.24, 0.24, -0.34, 0.34, -0.42, 0.42];
/**
 * The place of a tag on its own cell: wholly inside it, and over none of `keep`, the plates, windows and
 * whatever else is on that door. Null when the cell is too small in the picture, or has no blank part.
 */
export function seatOf(
  w: number,
  h: number,
  t: Face,
  keep: readonly Face[],
  project: Project,
  pane: { width: number; height: number },
  was?: Pick<Seat, 'u' | 'v'> | null,
): Seat | null {
  const q = faceOf(t, project);
  if (!q) return null;
  const span = (k: 0 | 1) => Math.max(...q.map((p) => p[k])) - Math.min(...q.map((p) => p[k]));
  if (span(0) < w + 4 || span(1) < h + 4) return null;
  const taken = keep.map((k) => outlineOf(k, false, project)).filter((r) => r !== null);
  const at = (u: number, v: number): Seat | null => {
    const p = project(onFace(t, u, v));
    if (!p) return null;
    const r: Rect = [p[0] - w / 2 - 2, p[1] - h / 2 - 2, p[0] + w / 2 + 2, p[1] + h / 2 + 2];
    if (r[0] < 0 || r[1] < 0 || r[2] > pane.width || r[3] > pane.height) return null;
    if (![r[0], r[2]].every((x) => [r[1], r[3]].every((y) => within(q, x, y)))) return null;
    return taken.some((k) => area(r, k) > 0) ? null : { u, v, x: p[0], y: p[1] };
  };
  const same = was && at(was.u, was.v);
  if (same) return same;
  for (const v of updown)
    for (const u of across) {
      const s = at(u, v);
      if (s) return s;
    }
  return null;
}
/** Places off a lineup for the tag of one of its devices, from the middle of the lower edge: over it, beside it, under it. `body` is the lineup in the pane. */
export function asides(w: number, h: number, own: Rect, body: Rect): Corner[] {
  const x = (own[0] + own[2]) / 2;
  const mid = (own[1] + own[3]) / 2 + h / 2;
  const row = (y: number) => [0, 0.6, -0.6, 1.2, -1.2].map((k): Corner => [x + k * w, y]);
  const over = [0, 1, 2, 3, 4].flatMap((k) => row(body[1] - 10 - k * (h + 6)));
  return [...over.slice(0, 5), [body[2] + 12 + w / 2, mid], [body[0] - 12 - w / 2, mid], ...over.slice(5), ...row(body[3] + 10 + h)];
}

/** How far around the camera a part can still be read, in metres. */
const NEAR = 14;
/**
 * The point over an item where its tag stands: over its top, or of a tall one whose top is out of the
 * pane the highest point that is still in it. A tag at the place of a top that nobody sees would
 * stand beside another pole. `room` is what the tag itself needs, in pixels.
 */
export function crownOf(t: Pick<Target, 'center' | 'size' | 'body'>, project: Project, room: number): readonly [number, number] | null {
  const [x, y, z] = t.center;
  const half = t.size[1] / 2;
  const top = project([x, y + half + (t.body ? 0.14 : 0.05), z]);
  if (!t.body || t.size[1] < TALL || (top && top[1] >= room)) return top;
  const foot = project([x, y - half, z]);
  if (!foot || foot[1] < room) return top;
  let [lo, hi] = [y - half, y + half];
  let at = foot;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    const p = project([x, mid, z]);
    if (p && p[1] >= room) [lo, at] = [mid, p];
    else hi = mid;
  }
  return at;
}
const TALL = 6;

/**
 * Does a chip lie on a plate, a handle or a screen of its own unit? Near a deep cabinet the middle of its
 * top is lower in the picture than the upper edge of its front, and there the name of one breaker stands.
 */
export function onPlate(chip: Rect, plates: readonly Target[], eye: V3, project: Project): boolean {
  return plates.some((p) => {
    if (!facing(p, eye)) return false;
    const r = outlineOf(p, false, project);
    return !!r && area(chip, r) > 0;
  });
}

/** What lies around an item in the picture. Null when it is behind the camera. */
export function aroundOf(t: Target, targets: readonly Target[], eye: V3, project: Project, pane: { width: number; height: number }): Around | null {
  const own = outlineOf(t, t.body, project);
  if (!own) return null;
  const out: Around = { own, body: t.body, mine: [], read: [], cells: [], pane };
  for (const q of targets) {
    if (q.body || q === t) continue;
    const d: V3 = [q.center[0] - eye[0], q.center[1] - eye[1], q.center[2] - eye[2]];
    if (Math.hypot(...d) > NEAR || q.normal[0] * d[0] + q.normal[1] * d[1] + q.normal[2] * d[2] >= 0) continue;
    // a plate far behind the item is not what a person confuses with it
    if (q.host !== t.host && q.room !== t.room) continue;
    const r = outlineOf(q, false, project);
    if (!r || r[2] < 0 || r[3] < 0 || r[0] > pane.width || r[1] > pane.height) continue;
    const same = q.id === t.id;
    if (READ.has(q.part)) (same ? out.mine : out.read).push(r);
    else if (!same) out.cells.push(r);
  }
  return out;
}

const EDGE = 6;
/**
 * The best place for a tag of `w` by `h`. `was` is where it stood before, measured from the item, so
 * that it stays there while the camera turns and only moves when it would come to lie on something.
 */
export function spotFor(w: number, h: number, a: Around, was?: { dx: number; dy: number } | null): Spot {
  const { own, pane } = a;
  const [X1, Y1] = [pane.width - w - EDGE, pane.height - h - EDGE];
  const mid = (own[0] + own[2]) / 2 - w / 2;
  let best: Spot = { x: clamp(mid, EDGE, X1), y: clamp(own[1] - h - EDGE, EDGE, Y1), lead: false };
  let least = Infinity;
  const full = w * h;
  const reach: Rect = [own[0] - 12, own[1] - 12, own[2] + 12, own[3] + 12];
  const over = (r: Rect, list: readonly Rect[]) => list.reduce((n, q) => n + area(r, q), 0) / full;
  const attempt = (px: number, py: number, bonus = 0) => {
    const x = clamp(px, EDGE, X1);
    const y = clamp(py, EDGE, Y1);
    const r: Rect = [x - 2, y - 2, x + w + 2, y + h + 2];
    const [mx, my] = [x + w / 2, y + h / 2];
    const dx = Math.max(own[0] - mx, 0, mx - own[2]);
    const dy = Math.max(own[1] - my, 0, my - own[3]);
    const lead = area(r, reach) === 0;
    let cost = -bonus + (lead ? 30 : 0) + Math.hypot(dx, dy) * 0.12 + Math.abs(mx - (own[0] + own[2]) / 2) * 0.03;
    // a unit is named above its top, a device inside its own brackets
    cost += a.body ? (area(r, own) / full) * 40 + (my > own[3] ? 6 : 0) : ((full - Math.min(full, area(r, own))) / full) * 14 + Math.max(0, y - own[1]) * 0.02;
    // where the plate and the handle of a device are not known, rather beside it, or at the foot of its door
    if (!a.body && !a.mine.length && !a.busy) cost += (area(r, own) / full) * (own[3] - own[1] > h * 2.6 ? 12 + ((own[3] - y - h) / (own[3] - own[1])) * 60 : 60);
    if (cost >= least) return;
    const read = over(r, a.read);
    if (read > 0) cost += 1000 + read * 1000;
    const mine = over(r, a.mine);
    if (mine > 0) cost += 300 + mine * 300;
    if (cost >= least) return;
    if (a.busy) {
      // a lamp is small, and still the one thing on a blank door that a person looks for
      const busy = over(r, a.busy);
      cost += busy * 70 + (busy > 0 ? 25 : 0);
    }
    cost += over(r, a.cells) * 90;
    if (!a.body && a.cells.some((q) => mx > q[0] && mx < q[2] && my > q[1] && my < q[3]) && !(mx > own[0] && mx < own[2] && my > own[1] && my < own[3])) cost += 3000;
    if (cost >= least) return;
    least = cost;
    best = { x, y, lead };
  };
  if (was) attempt(own[0] + was.dx, own[1] + was.dy, 18);
  attempt(mid, own[1] - h - EDGE);
  for (let y = EDGE; y <= Y1; y += 9) for (let x = EDGE; x <= X1; x += 14) attempt(x, y);
  // the lines right inside the brackets, which the raster may miss
  for (const y of [own[1] + 3, own[3] - h - 3]) for (const x of [mid, own[0] + 3, own[2] - w - 3]) attempt(x, y);
  return best;
}
