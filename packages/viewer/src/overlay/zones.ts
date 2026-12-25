/**
 * Working spaces of neighbours overlap: side by side in a lineup, and face to face over an aisle.
 * Spaces of one kind along one front become one field with one text, and every text gets a place
 * where it covers no other. Pure.
 */
import type { ClearZone, PlacedUnit } from '@openline3d/core';

export type Rect = [number, number, number, number];
export interface Zone {
  rect: Rect;
  /** the text reads towards the equipment for a person who walks up to it */
  turn: number;
  depth: number;
  rule: string;
  room: string;
  /** centre and size of the text, seen from its reader: across, and away from the equipment */
  text: { x: number; y: number; w: number } | null;
}
export const TEXT_H = 0.27;
const MOST = 1.9;
const LEAST = 0.4;

const quarter = (turn: number) => Math.abs(Math.sin(turn)) > 0.7;
const overlap = (a: Rect, b: Rect) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.01 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.01;

/** Where the text lies on the floor of the plan. */
export function textRect(z: Zone): Rect | null {
  if (!z.text) return null;
  const [cx, cz] = [(z.rect[0] + z.rect[2]) / 2, (z.rect[1] + z.rect[3]) / 2];
  const [w, h] = sizeOf(z);
  const [px, pz] = [z.text.x - w / 2, z.text.y - h / 2];
  const [c, s] = [Math.cos(z.turn), Math.sin(z.turn)];
  const [x, y] = [cx + px * c + pz * s, cz - px * s + pz * c];
  const [hx, hz] = quarter(z.turn) ? [TEXT_H / 2, z.text.w / 2] : [z.text.w / 2, TEXT_H / 2];
  return [x - hx, y - hz, x + hx, y + hz];
}
/** Across the front, and out from it. */
export function sizeOf(z: Pick<Zone, 'rect' | 'turn'>): [number, number] {
  const [w, d] = [z.rect[2] - z.rect[0], z.rect[3] - z.rect[1]];
  return quarter(z.turn) ? [d, w] : [w, d];
}

export function zonesOf(clear: readonly ClearZone[], units: readonly Pick<PlacedUnit, 'key' | 'rotY' | 'room'>[]): Zone[] {
  const out: Zone[] = [];
  for (const c of clear) {
    const u = units.find((q) => q.key === c.unit);
    if (!u) continue;
    const turn = u.rotY + (c.face === 'rear' ? Math.PI : 0);
    out.push({ rect: [...c.rect] as Rect, turn, depth: c.depth, rule: c.rule, room: u.room, text: null });
  }
  // one field for all that share a front line
  for (let again = true; again; ) {
    again = false;
    outer: for (let i = 0; i < out.length; i++)
      for (let k = i + 1; k < out.length; k++) {
        const [a, b] = [out[i]!, out[k]!];
        if (a.room !== b.room || a.rule !== b.rule || Math.abs(a.depth - b.depth) > 0.01 || Math.cos(a.turn - b.turn) < 0.99) continue;
        const [n0, n1, f0, f1] = quarter(a.turn) ? ([1, 3, 0, 2] as const) : ([0, 2, 1, 3] as const);
        if (Math.abs(a.rect[f0] - b.rect[f0]) > 0.02 || Math.abs(a.rect[f1] - b.rect[f1]) > 0.02) continue;
        if (Math.min(a.rect[n1], b.rect[n1]) - Math.max(a.rect[n0], b.rect[n0]) < -0.05) continue;
        a.rect[n0] = Math.min(a.rect[n0], b.rect[n0]);
        a.rect[n1] = Math.max(a.rect[n1], b.rect[n1]);
        out.splice(k, 1);
        again = true;
        break outer;
      }
  }
  const taken: Rect[] = [];
  for (const z of out) {
    const [w, h] = sizeOf(z);
    const full = Math.min(w - 0.2, MOST);
    search: for (const tw of [full, full * 0.75, full * 0.55]) {
      if (tw < LEAST || h < TEXT_H + 0.15) break;
      const ys = [h - 0.225, h / 2, 0.24, h * 0.7, h * 0.3];
      const side = (w - tw) / 2 - 0.1;
      for (const y of ys)
        for (const x of side > 0.05 ? [0, side, -side, side / 2, -side / 2] : [0]) {
          z.text = { x: w / 2 + x, y, w: tw };
          const r = textRect(z)!;
          if (!taken.some((q) => overlap(q, r))) {
            taken.push(r);
            break search;
          }
        }
      z.text = null;
    }
  }
  return out;
}
