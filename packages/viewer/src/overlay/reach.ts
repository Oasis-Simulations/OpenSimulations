/**
 * Which tag the pointer or the keyboard is on. The tags let every pointer event through to the picture
 * under them, so a drag that starts on a tag turns the camera and the wheel zooms; the picker asks here
 * first what the pointer is on. Pure.
 */

/** a tag as it stands in the pane: `x` is its middle, `y` its lower edge */
export interface Standing {
  shown: boolean;
  weight: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The tag under a point of the pane. Where two overlap the one that is drawn on top counts. */
export function tagAt<T extends Standing>(tags: readonly T[], x: number, y: number): T | null {
  let best: T | null = null;
  for (const t of tags) {
    if (!t.shown || Math.abs(x - t.x) > t.w / 2 || y > t.y || y < t.y - t.h) continue;
    if (!best || t.weight > best.weight) best = t;
  }
  return best;
}

export const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The tag that an arrow key goes to: the nearest one on that side, rather straight ahead than aslant. */
export function tagBeside<T extends Standing>(tags: readonly T[], from: Standing, [dx, dy]: readonly [number, number]): T | null {
  let best: T | null = null;
  let least = Infinity;
  for (const t of tags) {
    if (!t.shown || t === from) continue;
    const [ax, ay] = [t.x - from.x, t.y - from.y];
    const ahead = ax * dx + ay * dy;
    if (ahead < 4) continue;
    const cost = ahead + Math.abs(ax * dy) * 2.5 + Math.abs(ay * dx) * 2.5;
    if (cost >= least) continue;
    least = cost;
    best = t;
  }
  return best;
}
