/**
 * Places in the open without a fence: the strip of roof with what stands on it, cut where the rest of
 * the roof is taken away, and the parking bays of the vehicle chargers.
 */
import type * as THREE from 'three';
import type { PlacedUnit, PlanRoom } from '@openline3d/core';
import { fitText } from '@openline3d/scene-kit';
import { footprint } from '../space/space';
import type { RoomBatch } from './batch';
import * as M from './materials';
import type { SignSheet } from './signs';

/** The layers of the roof, and the steel around and under them. */
export interface RoofSkin {
  deck: THREE.Material;
  core: THREE.Material;
  top: THREE.Material;
  steel: THREE.Material;
}
/** From the front of the machines to the cut. */
const TOE = 0.14;
/** Where the roof ends when one looks down past it: just before the machines that stand on it. */
export const roofCut = (r: PlanRoom, units: readonly PlacedUnit[]): number => Math.min(r.rect[3], Math.max(...units.map((u) => footprint(u).z1)) + TOE);

/**
 * A strip of the roof: steel deck, insulation and membrane on two beams, with a low upstand along the
 * wall that carries it. It is cut before the machines, with an angle around the cut. What lies in front
 * of the cut is the floor of who works there; it has a skin of its own, because from above it would
 * hide the equipment under it.
 */
export function roofStrip(b: RoomBatch, r: PlanRoom, units: readonly PlacedUnit[], back: RoofSkin, front: RoofSkin) {
  const [x0, z0, x1, z1] = r.rect;
  const y = r.floorY;
  const zc = roofCut(r, units);
  const E = 0.05;
  const layers = (s: RoofSkin, from: number, to: number) => {
    b.span(s.deck, [x0, y - 0.18, from], [x1, y - 0.14, to]);
    b.span(s.core, [x0, y - 0.14, from], [x1, y - 0.02, to]);
    // the membrane stops short of the cut, so that the layers show; the front piece laps over it
    b.span(s.top, [x0 + 0.02, y - 0.02, s === front ? from - E - 0.02 : from], [x1 - 0.02, y, to - 0.02]);
    for (const [a, c] of [
      [x0 - E, x0],
      [x1, x1 + E],
    ] as const)
      b.span(s.steel, [a, y - 0.18, from], [c, y - 0.135, to + E]);
    b.span(s.steel, [x0, y - 0.18, to], [x1, y - 0.135, to + E]);
    for (const x of [x0 + 0.35, x1 - 0.35]) {
      for (const h of [0.181, 0.372]) b.span(s.steel, [x - 0.05, y - h - 0.008, from], [x + 0.05, y - h, to - 0.04]);
      b.span(s.steel, [x - 0.004, y - 0.373, from], [x + 0.004, y - 0.188, to - 0.04]);
    }
  };
  const all = zc > z1 - 0.2;
  layers(back, z0, all ? z1 : zc);
  // it starts at the angle around the cut
  if (!all) layers(front, zc + E, z1);
  b.span(back.top, [x0, y - 0.02, z0 - 0.1], [x1, y + 0.2, z0 + 0.1]);
  b.span(back.steel, [x0, y + 0.2, z0 - 0.13], [x1, y + 0.225, z0 + 0.13]);
  // a switch without a stand of its own hangs on a frame of strut
  for (const u of units) b.of([u.key, null], () => stand(b, u, y, back.steel));
}
function stand(b: RoomBatch, u: PlacedUnit, y: number, steel: THREE.Material) {
  const body = u.parts.find((p) => p.part === 'body');
  if (!body || body.center[1] - body.size[1] / 2 < 0.4 || u.siting !== 'wall') return;
  const f = footprint(u);
  const z = f.z0 - 0.025;
  const [lo, hi] = [body.center[1] - body.size[1] / 2, body.center[1] + body.size[1] / 2];
  for (const x of [f.x0 - 0.06, f.x1 + 0.06]) {
    b.span(steel, [x - 0.021, y, z - 0.021], [x + 0.021, y + hi + 0.05, z + 0.021]);
    b.span(steel, [x - 0.09, y, z - 0.16], [x + 0.09, y + 0.07, z + 0.16]);
  }
  for (const h of [lo + 0.06, hi - 0.06]) b.span(steel, [f.x0 - 0.08, y + h - 0.021, z], [f.x1 + 0.08, y + h + 0.021, z + 0.022]);
}

/** One bay for each charger, open to the south: two lines, a wheel stop and the word on the ground. */
export function bays(b: RoomBatch, r: PlanRoom, units: readonly PlacedUnit[], signs: SignSheet) {
  const [, , , z1] = r.rect;
  const y = -0.1;
  const line = (x: number, from: number) => b.floor(M.roadPaint(), x - 0.05, from, x + 0.05, z1, y + 0.004);
  const mine = units.map((u) => ({ x: u.pos[0], front: footprint(u).z1 })).sort((p, q) => p.x - q.x);
  mine.forEach((m, i) => {
    const left = i ? (mine[i - 1]!.x + m.x) / 2 : r.rect[0] + 0.05;
    const right = i + 1 < mine.length ? (mine[i + 1]!.x + m.x) / 2 : r.rect[2] - 0.05;
    const from = m.front + 0.3;
    if (!i) line(left, from);
    line(right, from);
    b.span(M.plinth(), [m.x - 0.9, y, from + 0.62], [m.x + 0.9, y + 0.12, from + 0.76]);
    signs.floor(b, 'ev', [m.x, y + 0.006, (from + 0.76 + z1) / 2], 1.5, 0.5, painted('EV', '#eef0ee'));
  });
}

const painted =
  (word: string, color: string) =>
  (g: CanvasRenderingContext2D, w: number, h: number): void => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, word, w / 2, h * 0.54, w * 0.94, h * 0.98, 800);
  };
