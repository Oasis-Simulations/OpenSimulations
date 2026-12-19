/** The page of the editor and the scale of our symbols on it. */
import { buildModel, type OneLine, type SheetLayout } from '@openline3d/core';
import { drawnLayout, labelBox } from '@openline3d/layout';
import type { Rect } from '../viewport';

export type XY = readonly [number, number];
export interface Underlay {
  url: string;
  w: number;
  h: number;
}
export interface Frame {
  /** sheet units per unit of `pos` */
  k: number;
  page: Rect;
}
/** What is selected: items, or one wire. */
export interface Picked {
  ids: ReadonlySet<string>;
  edge: string | null;
}
export const NONE: Picked = { ids: new Set(), edge: null };

export function frameOf(doc: OneLine, given: boolean, underlay: Underlay | undefined): Frame {
  const model = buildModel(doc);
  const k = given ? natural(doc) : 1;
  if (underlay) return { k, page: [0, 0, k * underlay.w, k * underlay.h] };
  return { k, page: around(drawnLayout(model, { exact: true, scale: k }), 60) };
}
/**
 * The scale at which our symbols are about as large as those on the page: neighbours on a one-line
 * stand some 50 units apart. Symbols may touch here; a scan is what it is.
 */
export function natural(doc: OneLine): number {
  const at = doc.nodes.filter((n) => n.pos);
  const near = at.map((n) => {
    let d = Infinity;
    for (const o of at) {
      if (o === n) continue;
      const reach = (axis: 'h' | 'v') => (n.bar?.dir === axis ? n.bar.half : 0) + (o.bar?.dir === axis ? o.bar.half : 0);
      const [dx, dy] = [Math.abs(n.pos!.x - o.pos!.x) - reach('h'), Math.abs(n.pos!.y - o.pos!.y) - reach('v')];
      const here = Math.hypot(Math.max(0, dx), Math.max(0, dy));
      if (here > 1e-6) d = Math.min(d, here);
    }
    return d;
  });
  const sorted = near.filter(Number.isFinite).sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)];
  return mid ? 50 / mid : 1;
}
export function around(l: SheetLayout, pad: number): Rect {
  const all = Object.values(l.nodes).flatMap((n) => [n.box, labelBox(n.label)]);
  const [x, y] = [Math.min(...all.map((b) => b[0])) - pad, Math.min(...all.map((b) => b[1])) - pad];
  return [x, y, Math.max(...all.map((b) => b[0] + b[2])) + pad - x, Math.max(...all.map((b) => b[1] + b[3])) + pad - y];
}
export const union = (a: Rect, b: Rect): Rect => {
  const [x, y] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
};
