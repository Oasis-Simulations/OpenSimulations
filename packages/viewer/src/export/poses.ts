/** Where a person with a camera would stand to take pictures of the equipment. Pure. */
import type { V3 } from '@openline3d/core';
import { standAt, type Pose } from '../camera/poses';
import { EYE, isFree } from '../camera/walk';
import { blocked, walkable, type Space } from '../space/space';
import type { Target } from '../space/targets';

export interface Shot {
  pose: Pose;
  /** the unit the picture is about */
  host: string;
  view: 'front' | 'left' | 'right' | 'along' | 'close';
}
type Room = Pick<Space, 'blockers' | 'roomAt' | 'floorAt' | 'roofs' | 'bounds'>;

export function shotsOf(targets: readonly Target[], space: Room, fov: number, aspect: number): Shot[] {
  const out: Shot[] = [];
  for (const t of targets) {
    if (!t.body) continue;
    const n: [number, number] = [t.normal[0], t.normal[2]];
    const side: [number, number] = [n[1], -n[0]];
    const face = (a: number): V3 => [t.center[0] + n[0] * (t.size[2] / 2) + side[0] * a, t.center[1], t.center[2] + n[1] * (t.size[2] / 2) + side[1] * a];
    const y = space.floorAt(t.center[0], t.center[2], t.center[1]) + EYE;
    const home = space.roomAt(...flat(face(0), n, 0.35), y - EYE)?.id ?? null;
    const { blockers } = walkable(space, t.center[0], t.center[2], y - EYE);
    const tryAt = (a: number, d: number, off: number, view: Shot['view']): boolean => {
      const f = face(a);
      const x = f[0] + n[0] * d + side[0] * off;
      const z = f[2] + n[1] * d + side[1] * off;
      if (!isFree(x, z, blockers, 0.2) || (space.roomAt(x, z, y - EYE)?.id ?? null) !== home) return false;
      if (blocked(blockers, x, z, f[0], f[2], 0, t.host)) return false;
      const reach = Math.hypot(d, off) * 0.45;
      out.push({ host: t.host, view, pose: { eye: [x, y, z], at: [f[0], Math.max(y - reach, Math.min(y + 0.1, t.center[1] + 0.15)), f[2]] } });
      return true;
    };
    const first = (a: number, off: (d: number) => number, view: Shot['view'], from: number) => {
      for (let d = from; d >= 0.8; d -= 0.15) if (tryAt(a, d, off(d), view)) return;
    };
    // the whole unit, then one stop per 1.8 m of a long lineup
    out.push({ host: t.host, view: 'front', pose: standAt(t, space, fov, aspect) });
    const stops = Math.round(t.size[0] / 1.8);
    if (stops > 1) for (let i = 0; i < stops; i++) first(((i + 0.5) / stops - 0.5) * t.size[0], () => 0, 'close', 1.7);
    first(-t.size[0] * 0.2, (d) => -d * 0.75, 'left', 2.2);
    first(t.size[0] * 0.2, (d) => d * 0.75, 'right', 2.2);
    if (t.size[0] > 3) first(-t.size[0] * 0.3, (d) => t.size[0] * 0.5 + d * 0.5, 'along', 1.4);
  }
  return out;
}
const flat = (f: V3, n: [number, number], d: number): [number, number] => [f[0] + n[0] * d, f[2] + n[1] * d];
