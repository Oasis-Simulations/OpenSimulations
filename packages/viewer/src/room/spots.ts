/** Free places on a wall beside a door, for what hangs there. Pure. */
import { footprint, type Space } from '../space/space';
import type { Opening, Wall } from '../space/walls';

/** how far off a door a thing may hang that belongs to it */
const FAR = 3;

/**
 * Nearest place along the wall, first on the wanted side of the door, for a thing `half` wide to
 * each side and `deep` off the wall. It keeps clear of equipment, other doors and the wall ends,
 * and out of working spaces, which stay empty. Null when there is no such place.
 */
export function besideDoor(
  space: Pick<Space, 'plan'>,
  w: Pick<Wall, 'axis' | 'c' | 't' | 'a0' | 'a1' | 'openings'>,
  o: Pick<Opening, 'at' | 'w'>,
  side: 1 | -1,
  want: { half: number; deep: number; gap: number; first: 1 | -1; working?: boolean },
): number | null {
  const { half, deep, gap, first, working = false } = want;
  const face = w.c + (w.t / 2) * side;
  const [c0, c1] = side > 0 ? [face, face + deep] : [face - deep, face];
  // equipment and working spaces as spans along this wall, as far as they reach into the strip
  const taken: [number, number][] = [];
  const add = (x0: number, z0: number, x1: number, z1: number, pad: number) => {
    const [a0, a1, d0, d1] = w.axis === 'x' ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
    if (d0 < c1 && d1 > c0) taken.push([a0 - pad, a1 + pad]);
  };
  for (const u of space.plan.units) {
    const f = footprint(u);
    add(f.x0, f.z0, f.x1, f.z1, 0.05);
  }
  if (working) for (const z of space.plan.clear) add(...z.rect, 0);
  for (const q of w.openings) taken.push([q.at - q.w / 2 - 0.1, q.at + q.w / 2 + 0.1]);
  const free = (a: number) => a - half > w.a0 + 0.15 && a + half < w.a1 - 0.15 && taken.every(([x, y]) => a + half < x || a - half > y);
  for (let d = o.w / 2 + gap; d < o.w / 2 + FAR; d += 0.1) for (const s of [first, -first]) if (free(o.at + s * d)) return o.at + s * d;
  return null;
}
