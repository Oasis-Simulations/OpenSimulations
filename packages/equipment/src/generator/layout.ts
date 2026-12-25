/** Where everything sits on the enclosure. The spec and the model both read it, so they cannot disagree. */
import type { Enclosure } from './sizes';

export interface Bay {
  use: 'louver' | 'door' | 'panel' | 'plenum';
  x0: number;
  x1: number;
  /** side of the leaf that has the hinges */
  hinge: -1 | 1;
}
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface GenLayout {
  L: number;
  W: number;
  H: number;
  /** half the enclosure width: the plane of the wall panels */
  zf: number;
  /** half the enclosure length */
  xe: number;
  tank: number;
  skid: number;
  /** bottom and top of the walls */
  y0: number;
  y1: number;
  doorTop: number;
  bays: Bay[];
  ctrl: Spot;
  plate: Spot;
  fuel: Spot;
  /** middle of each stiffener of the tank. The front has none where the fill box is. */
  ribs: { front: number[]; rear: number[] };
  /** middle of the lifting lugs, the same on both sides, and of the ground pad on the front */
  lugs: number[];
  ground: number;
  /** the sign about the fuel, on the plate between two stiffeners */
  notice: Spot;
  breakers: Spot[];
  stacks: { x: number; z: number; r: number }[];
}

/** Width of a stiffener of the tank, of a lifting lug and of the ground pad. */
export const RIB = 0.05;
export const LUG = 0.17;
export const PAD = 0.06;

/** The place for a sign of this width nearest to the left of the fill box, clear of everything that stands on that side of the tank. */
function clearOf(taken: readonly (readonly [x: number, w: number])[], w: number, before: number, from: number): number {
  const ends = taken.map(([x, k]) => [x - k / 2, x + k / 2] as const).sort((a, b) => a[0] - b[0]);
  const gaps: [number, number][] = [];
  let at = from;
  for (const [a, b] of ends) {
    if (a - at >= w + 0.04) gaps.push([at, a]);
    at = Math.max(at, b);
  }
  const middle = gaps.map(([a, b]) => (a + b) / 2);
  return middle.filter((x) => x < before).pop() ?? middle[0]!;
}

/** Inlet and alternator at -x, radiator and upward discharge at +x. Doors and the controller are on the long side a person walks along. */
export function genLayout(e: Enclosure, breakers: number): GenLayout {
  const { L, W, H, tank } = e;
  // the roof's drip edge and the tank stand 20 mm out from the walls, and are the full width of the set
  const zf = W / 2 - 0.02;
  const xe = L / 2 - 0.02;
  const skid = L < 3 ? 0.1 : L < 7 ? 0.16 : 0.25;
  const y0 = tank + skid;
  const y1 = H - (L < 3 ? 0.13 : L < 7 ? 0.21 : 0.32);
  const doorTop = Math.min(y0 + 2.1, y1 - 0.09);

  const wl = Math.min(1.9, L * 0.165);
  const wp = Math.min(2.1, L * 0.2);
  const run = 2 * xe - wl - wp;
  const slots = Math.max(2, Math.round(run / (L < 2.5 ? 0.6 : L < 5 ? 0.72 : 0.92)));
  const dw = run / slots;
  const bays: Bay[] = [{ use: 'louver', x0: -xe, x1: -xe + wl, hinge: -1 }];
  for (let i = 0; i < slots; i++) {
    // pairs of doors with a fixed panel between them; an odd last bay is a single door
    const k = i % 3;
    const x0 = -xe + wl + i * dw;
    bays.push({ use: k === 2 ? 'panel' : 'door', x0, x1: x0 + dw, hinge: k === 0 && i < slots - 1 ? -1 : 1 });
  }
  bays.push({ use: 'plenum', x0: xe - wp, x1: xe, hinge: 1 });

  const mid = (b: Bay) => (b.x0 + b.x1) / 2;
  const d0 = bays[1]!;
  const d1 = bays[2]!;
  const cw = Math.min(0.36, dw * 0.66);
  const ctrl: Spot = { x: mid(d0), y: Math.min(doorTop - 0.27, Math.max(y0 + 0.62, 1.58)), w: cw, h: cw * 0.86 };
  const pw = Math.min(0.42, dw * 0.74);
  const plate: Spot = { x: mid(d1), y: Math.min(doorTop - (L < 3 ? 0.13 : 0.2), 2.02), w: pw, h: pw * 0.4 };
  const cols = breakers > 2 ? 2 : 1;
  const rows = Math.max(1, Math.ceil(breakers / cols));
  const top = plate.y - plate.h / 2 - 0.07;
  const free = top - (y0 + 0.12);
  // many rows stand closer together, so that each keeps some height
  const gap = Math.min(0.03, (free / rows) * 0.4);
  const bh = Math.min(0.4, (free - gap * (rows - 1)) / rows);
  const bw = Math.min(bh * 0.72, (dw * 0.72) / cols);
  const at = (i: number): Spot => ({
    x: mid(d1) + (cols === 1 ? 0 : (i % cols === 0 ? -1 : 1) * (bw / 2 + 0.015)),
    y: top - bh / 2 - Math.floor(i / cols) * (bh + gap),
    w: bw,
    h: bh,
  });

  const fh = Math.min(0.26, tank * 0.66);
  const plenum = bays[bays.length - 1]!;
  const r = L < 3 ? 0.032 : L < 5 ? 0.05 : L < 7 ? 0.08 : 0.125;
  const two = L > 7;
  const fuel: Spot = { x: plenum.x0 - 0.1, y: tank * 0.52, w: Math.min(0.52, L * 0.2), h: fh };
  const n = Math.max(3, Math.round(L / 0.62));
  const rear = Array.from({ length: n + 1 }, (_, i) => -L / 2 + 0.03 + ((L - 0.06) * i) / n);
  const front = rear.filter((x) => Math.abs(x - fuel.x) > fuel.w / 2 + 0.06);
  const inset = L < 3 ? 0.15 : 0.34;
  const lugs = [-xe + inset, xe - inset];
  const ground = -xe + 0.62;
  const nh = Math.min(0.13, tank * 0.42);
  const taken = [...front.map((x) => [x, RIB] as const), ...lugs.map((x) => [x, LUG] as const), [ground, PAD] as const, [fuel.x, fuel.w] as const];
  return {
    L,
    W,
    H,
    zf,
    xe,
    tank,
    skid,
    y0,
    y1,
    doorTop,
    bays,
    ctrl,
    plate,
    fuel,
    ribs: { front, rear },
    lugs,
    ground,
    notice: { x: clearOf(taken, nh * 2, fuel.x, -L / 2), y: tank * 0.52, w: nh * 2, h: nh },
    breakers: Array.from({ length: Math.max(1, breakers) }, (_, i) => at(i)),
    stacks: two
      ? [
          { x: mid(plenum), z: -W * 0.2, r },
          { x: mid(plenum), z: W * 0.2, r },
        ]
      : [{ x: mid(plenum), z: W * 0.16, r }],
  };
}
