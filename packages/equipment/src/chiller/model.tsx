import { useMemo } from 'react';
import type * as THREE from 'three';
import { useNode, useSession } from '@openline3d/session';
import {
  blackPlastic,
  brass,
  brushedSteel,
  built,
  copper,
  darkSteel,
  fitText,
  glass,
  lampMaterial,
  Parts,
  Pick,
  rubber,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { conduit } from '../shared/steelwork';
import { loadFacts, type LoadFacts } from '../shared/facts';
import { along, flange, foam, groovedCoupling, lathe, pipe, studs } from '../shared/piping';
import { drawNameplate } from '../shared/screens';
import { WorkScreen } from '../pump/Panel';
import { supplyOfLoad } from '../pump/running';
import { unknownLens } from '../shared/known';
import { labelSheet, tintBox, type LabelSheet } from '../shared/sheet';
import { paint as coat } from '../ups/hardware';
import { chillerLayout, frontZ, rearMachine, type ChillerLayout } from './spec';

const paint = () => coat('#93a09f', 0.46, 0.12, 0.7);
const white = () => coat('#d4d7d5', 0.44, 0.1, 0.65);

function labels(f: LoadFacts, l: ChillerLayout): LabelSheet {
  // `left`: the way that the water goes, seen by a person who faces the machine
  const flow = (text: string, left: boolean) => ({
    w: 0.3,
    h: 0.055,
    draw(g: CanvasRenderingContext2D, W: number, H: number) {
      g.fillStyle = '#f2f1ec';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#1f5fa8';
      const tip = left ? W * 0.02 : W * 0.98;
      const s = left ? 1 : -1;
      g.beginPath();
      g.moveTo(tip, H * 0.5);
      g.lineTo(tip + s * W * 0.06, H * 0.14);
      g.lineTo(tip + s * W * 0.06, H * 0.36);
      g.lineTo(tip + s * W * 0.13, H * 0.36);
      g.lineTo(tip + s * W * 0.13, H * 0.64);
      g.lineTo(tip + s * W * 0.06, H * 0.64);
      g.lineTo(tip + s * W * 0.06, H * 0.86);
      g.fill();
      g.fillStyle = '#15181d';
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      fitText(g, text, left ? W * 0.18 : W * 0.03, H * 0.54, W * 0.79, H * 0.56, 800);
    },
  });
  return labelSheet(`chiller|${l.size.join()}|${JSON.stringify(f)}`, {
    plate: { w: 0.26, h: 0.13, draw: (g, W, H) => drawNameplate(g, W, H, f, 'Chiller') },
    cwIn: flow('Condenser water in', false),
    cwOut: flow('Condenser water out', true),
    chIn: flow('Chilled water in', false),
    chOut: flow('Chilled water out', true),
    ...(l.twin && {
      cwInRear: flow('Condenser water in', true),
      cwOutRear: flow('Condenser water out', false),
      chInRear: flow('Chilled water in', true),
      chOutRear: flow('Chilled water out', false),
    }),
    main: {
      w: 0.12,
      h: 0.024,
      draw(g, W, H) {
        g.fillStyle = '#16181c';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#eef0f2';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        fitText(g, 'Main disconnect', W / 2, H * 0.55, W * 0.92, H * 0.62, 700);
      },
    },
    volt: {
      w: 0.17,
      h: 0.075,
      draw(g, W, H) {
        g.fillStyle = '#e8721c';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#111';
        g.fillRect(0, 0, W, H * 0.38);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#e8721c';
        fitText(g, 'WARNING', W / 2, H * 0.2, W * 0.8, H * 0.28, 800);
        g.fillStyle = '#111';
        fitText(g, f.v ? `${Math.round(f.v)} V inside` : 'Electric shock hazard', W / 2, H * 0.68, W * 0.9, H * 0.34, 800);
      },
    },
    relief: {
      w: 0.07,
      h: 0.034,
      draw(g, W, H) {
        g.fillStyle = '#f0efe9';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        fitText(g, 'Relief valve', W / 2, H * 0.3, W * 0.9, H * 0.3, 700);
        fitText(g, 'Pipe to outdoors', W / 2, H * 0.68, W * 0.9, H * 0.26, 600);
      },
    },
  });
}

/** Water boxes and caps, outward: [distance, share of the radius]. */
const NOZZLE_BOX: readonly [number, number][] = [
  [0.05, 0.95],
  [0.14, 0.95],
  [0.172, 0.9],
  [0.19, 0.8],
  [0.19, 0],
];
const CLOSED_BOX: readonly [number, number][] = [
  [0.05, 0.95],
  [0.085, 0.95],
  [0.125, 0.88],
  [0.155, 0.7],
  [0.175, 0.42],
  [0.183, 0],
];
const CAP: readonly [number, number][] = [
  [0, 1],
  [0.03, 0.93],
  [0.055, 0.7],
  [0.07, 0.35],
  [0.074, 0],
];
/** A profile for `lathe` on the side `s`. The points run up the axis, or the surface would face inward. */
function profile(pts: readonly [number, number][], r: number, s: number): [number, number][] {
  const out = pts.map(([d, f]): [number, number] => [s * d, f * r]);
  return s < 0 ? out.reverse() : out;
}

/** Shell with its tube sheets, water boxes and bolts. `cover` is what the barrel is seen in. */
function shell(b: Batch, l: ChillerLayout, y: number, r: number, cover: THREE.Material, insulated: boolean, pipeR: number, sheet: LabelSheet, names: [string, string]) {
  const p = paint();
  const seg = l.twin ? 28 : 44;
  const n = l.nozzles;
  const { x0, x1, zs } = l;
  const len = x1 - x0;
  const mid = (x0 + x1) / 2;
  b.cyl(cover, r, r, len, seg, [mid, y, zs], along('x'), true);
  if (insulated) {
    // butt joints of the foam sheets, taped
    for (let i = 1; i < 4; i++) b.cyl(cover, r + 0.004, r + 0.004, 0.06, seg, [x0 + (len * i) / 4, y, zs], along('x'));
  } else {
    // rolled plate: a girth weld and the long seam
    for (const f of [0.36, 0.7]) b.torus(cover, r, 0.004, [x0 + len * f, y, zs], [0, Math.PI / 2, 0]);
    b.box(cover, len, 0.007, 0.012, [mid, y - r * 0.62, zs + r * 0.785], [-0.9, 0, 0]);
  }
  // water boxes
  const box = insulated ? foam() : p;
  const rb = r * 0.965;
  const bolt = Math.max(0.008, r * 0.034);
  for (const s of [-1, 1] as const) {
    const xs = s < 0 ? x0 : x1;
    b.cyl(p, r * 1.05, r * 1.05, 0.03, seg, [xs + s * 0.035, y, zs], along('x'));
    lathe(b, box, [xs, y, zs], 'x', profile(s === n ? NOZZLE_BOX : CLOSED_BOX, rb, s), seg);
    studs(b, conduit(), [xs + s * 0.04, y, zs], 'x', r * 1.0, l.twin ? 14 : 20, bolt, 0.055);
  }
  // nozzles: in at the bottom, out at the top, because the water passes twice
  const ins = insulated ? pipeR + 0.019 : pipeR;
  const xn = n < 0 ? x0 : x1;
  const from = xn + n * 0.18;
  const coupling = l.mouth - n * 0.115;
  const stop = coupling - n * 0.05;
  for (const [i, sy] of [-1, 1].entries()) {
    const ny = nozzleY(y, r, ins, sy);
    b.cyl(p, pipeR, pipeR, Math.abs(l.mouth - from), 28, [(from + l.mouth) / 2, ny, zs], along('x'), true);
    if (insulated) b.cyl(foam(), ins, ins, Math.abs(stop - from), 28, [(from + stop) / 2, ny, zs], along('x'));
    groovedCoupling(b, coat('#77807f', 0.5, 0.12, 0.7), [coupling, ny, zs], 'x', pipeR);
    if (!l.twin) mouth(b, l.mouth, ny, zs, pipeR);
    // thermometer well with its lead
    const wx = from + n * 0.03;
    b.cyl(brass(), 0.011, 0.014, 0.05, 6, [wx, ny + sy * (ins + 0.02), zs]);
    b.cyl(blackPlastic(), 0.009, 0.009, 0.03, 10, [wx, ny + sy * (ins + 0.055), zs]);
    sheet.put(b, names[i]!, [xn - n * 0.27, y + sy * r * 0.42, zs + Math.sqrt(1 - 0.42 ** 2) * r + 0.007], [-sy * Math.asin(0.42), 0, 0]);
  }
}
/** The bore of an open stub, where the pipe of the plant starts. */
function mouth(b: Batch, x: number, y: number, z: number, r: number) {
  b.circle(rubber(), r * 0.95, 28, [x + 0.002, y, z], [0, -Math.PI / 2, 0]);
  b.ring(brushedSteel(), r * 0.93, r, 28, [x + 0.0005, y, z], [0, -Math.PI / 2, 0]);
}
/** Height of a water connection on a shell of radius `r` at `y`; `ins` is the radius of the pipe over its insulation. */
function nozzleY(y: number, r: number, ins: number, sy: number) {
  return y + sy * Math.max(Math.min(r * 0.965 * 0.86 - ins, r * 0.5), ins + 0.012);
}

/**
 * Header pipes of a twin: one for each water in and out, stacked on one line across the ends of both
 * machines, each with its connection to the plant in the middle.
 */
function headers(b: Batch, l: ChillerLayout) {
  const p = paint();
  const end = -l.size[0] / 2;
  const zm = l.w / 2 + l.zs;
  const [hc, he] = [l.headC, l.headE + 0.019];
  const gap = 0.045;
  const x = end + 0.2 + Math.max(hc, he);
  let y = 0.045;
  for (const [i, sy] of [-1, 1, -1, 1].entries()) {
    const cold = i > 1;
    const r = cold ? l.headE : l.headC;
    const over = cold ? he : hc;
    const pipeR = cold ? l.pipeE : l.pipeC;
    const ins = cold ? pipeR + 0.019 : pipeR;
    const skin = cold ? foam() : p;
    y += over;
    const ny = cold ? nozzleY(l.ye, l.re, ins, sy) : nozzleY(l.yc, l.rc, ins, sy);
    const half = zm + pipeR + 0.09;
    b.cyl(skin, over, over, half * 2, 26, [x, y, 0], along('z'));
    for (const s of [-1, 1]) {
      // end cap
      lathe(b, skin, [x, y, s * half], 'z', profile(CAP, over, s), 26);
      // branch from the machine, set over to the height of the header
      pipe(
        b,
        skin,
        [
          [l.mouth + 0.17, ny, s * zm],
          [l.mouth + 0.02, ny, s * zm],
          [x + over + 0.02, y, s * zm],
          [x, y, s * zm],
        ],
        ins,
        ins * 1.1,
        18,
        3,
      );
    }
    b.cyl(p, r, r, x - end, 26, [(x + end) / 2, y, 0], along('x'), true);
    if (cold) b.cyl(foam(), over, over, x - end - 0.16, 26, [(x + end + 0.16) / 2, y, 0], along('x'));
    groovedCoupling(b, coat('#77807f', 0.5, 0.12, 0.7), [end + 0.09, y, 0], 'x', r);
    mouth(b, end, y, 0, r);
    // stand under the lowest pipe
    if (!i)
      for (const s of [-1, 1]) {
        b.box(darkSteel(), 0.1, y, 0.012, [x, y / 2, s * zm * 0.5]);
        b.box(darkSteel(), 0.16, 0.01, 0.12, [x, 0.005, s * zm * 0.5]);
      }
    y += over + gap;
  }
}

function compressor(b: Batch, l: ChillerLayout, x: number, r: number, len: number, y: number) {
  const p = paint();
  const { zs } = l;
  const seg = l.twin ? 18 : 36;
  b.push([x, y, zs]);
  // motor barrel on the left, in foam because the suction gas cools it; rotor housing; discharge end
  const m = -len * 0.5;
  lathe(
    b,
    foam(),
    [0, 0, 0],
    'x',
    [
      [m, 0],
      [m, r * 0.72],
      [m + 0.03, r * 0.9],
      [m + 0.06, r * 0.98],
      [m + len * 0.4, r * 0.98],
    ],
    seg,
  );
  const f1 = m + len * 0.42;
  const f2 = m + len * 0.72;
  const f3 = m + len * 0.9;
  for (const [fx, fr] of [
    [f1, 1.12],
    [f2, 1.06],
  ] as const) {
    for (const s of [-1, 1]) b.cyl(p, r * fr, r * fr, 0.024, seg, [fx + s * 0.0125, 0, 0], along('x'));
    studs(b, conduit(), [fx, 0, 0], 'x', r * (fr - 0.07), l.twin ? 12 : 18, 0.009, 0.078);
  }
  lathe(
    b,
    p,
    [0, 0, 0],
    'x',
    [
      [f1, r * 0.98],
      [f1 + 0.05, r * 0.9],
      [f2 - 0.05, r * 0.82],
      [f2, r * 0.95],
    ],
    seg,
  );
  // the twin rotors show as two bulges on the housing
  for (const s of [-1, 1]) b.cyl(p, r * 0.52, r * 0.52, f2 - f1 - 0.05, 24, [(f1 + f2) / 2, -r * 0.3, s * r * 0.42], along('x'));
  lathe(
    b,
    p,
    [0, 0, 0],
    'x',
    [
      [f2, r * 0.95],
      [f2 + 0.04, r * 0.84],
      [f3 - 0.03, r * 0.8],
      [f3, r * 0.6],
      [f3, 0],
    ],
    seg,
  );
  // slide valve cylinder and its cap
  b.cyl(p, r * 0.36, r * 0.36, m + len - f3, 24, [(f3 + m + len) / 2, r * 0.1, 0], along('x'));
  b.cyl(p, r * 0.46, r * 0.46, 0.022, 24, [m + len - 0.011, r * 0.1, 0], along('x'));
  studs(b, conduit(), [m + len - 0.012, r * 0.1, 0], 'x', r * 0.4, 8, 0.007, 0.04);
  // cooling ribs along the top of the rotor housing
  for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) b.box(p, f2 - f1 - 0.06, r * 0.12, 0.012, [(f1 + f2) / 2, Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88], [a, 0, 0]);
  // sight glass and oil service valve
  b.cyl(brass(), 0.026, 0.026, 0.02, 20, [f2 + 0.04, r * 0.3, r * 0.79], along('z'));
  b.circle(glass(), 0.017, 18, [f2 + 0.04, r * 0.3, r * 0.79 + 0.0108]);
  // feet on the evaporator
  const drop = y - (l.ye + l.re);
  for (const fx of [f1 - len * 0.22, f2 + len * 0.06]) {
    b.box(darkSteel(), 0.09, 0.014, r * 1.7, [fx, -drop + 0.007 - 0.03, 0]);
    for (const s of [-1, 1]) {
      b.box(darkSteel(), 0.07, drop - r * 0.4 + 0.02, 0.014, [fx, -(drop + r * 0.4) / 2 - 0.02, s * r * 0.62]);
      b.cyl(rubber(), 0.026, 0.026, 0.022, 14, [fx, -drop + 0.022, s * r * 0.4]);
    }
  }
  b.pop();
  return { f1: x + f1, f2: x + f2, motor: x + m + len * 0.2, end: x + f3 };
}

/** One machine, with its control cabinet toward +z. */
function machine(b: Batch, l: ChillerLayout, sheet: LabelSheet, h: number, front: boolean) {
  const own = front ? '' : 'Rear';
  const p = paint();
  // four compressors have to share the budget of two
  const [round, arc] = l.twin ? [10, 3] : [16, 6];
  const { rc, yc, re, ye, zs, x0, x1, cab } = l;
  const len = x1 - x0;
  const back = -l.w / 2;

  shell(b, l, yc, rc, p, false, l.pipeC, sheet, [`cwIn${own}`, `cwOut${own}`]);
  shell(b, l, ye, re, foam(), true, l.pipeE, sheet, [`chIn${own}`, `chOut${own}`]);

  // end plates carry both shells and stand on the feet
  const top = ye + re * 0.72;
  const foot = yc - rc - 0.012;
  for (const x of [x0, x1]) {
    b.bevel(p, 0.028, top - foot, re * 2.06, 0.004, [x, (top + foot) / 2, zs], undefined, true);
    for (const s of [-1, 1]) b.torus(darkSteel(), 0.03, 0.009, [x, top - 0.05, zs + s * re * 0.86], [0, Math.PI / 2, 0]);
  }
  // feet: two channels across, with pads and anchor bolts, and saddles under the condenser
  for (const x of [x0 + len * 0.17, x1 - len * 0.17]) {
    const span = Math.min(l.w - 0.04, re * 2 + 0.36);
    const cz = Math.max(-l.w / 2 + span / 2 + 0.005, zs);
    b.box(p, 0.16, 0.012, span, [x, 0.086, cz], undefined, true);
    for (const s of [-1, 1]) b.box(p, 0.012, 0.062, span, [x + s * 0.074, 0.049, cz]);
    for (const s of [-1, 1]) {
      const z = cz + s * (span / 2 - 0.09);
      b.box(rubber(), 0.13, 0.018, 0.16, [x, 0.009, z]);
      b.cyl(conduit(), 0.011, 0.011, 0.03, 6, [x, 0.105, z + s * 0.02]);
    }
    const sh = yc - rc * 0.5 - 0.092;
    b.box(p, 0.014, sh, rc * 1.5, [x, 0.092 + sh / 2, zs]);
    for (const s of [-1, 1]) b.box(p, 0.13, sh, 0.012, [x, 0.092 + sh / 2, zs + s * rc * 0.72]);
  }

  // compressors
  const n = l.compressors;
  const cr = n > 1 ? h * 0.092 : h * 0.104;
  const clen = Math.min(n > 1 ? len * 0.42 : len * 0.52, 1.55);
  const cy = Math.min(ye + re + cr + 0.1, h - cr * 1.12 - 0.06);
  const xs = n > 1 ? [x0 + len * 0.26, x0 + len * 0.76] : [x0 + len * 0.42];
  for (const x of xs) {
    const c = compressor(b, l, x, cr, clen, cy);
    // suction rises from the evaporator into the motor end
    b.cyl(foam(), cr * 0.42, cr * 0.46, cy - ye - re + 0.06, 24, [c.motor, (cy + ye + re) / 2 - 0.04, zs]);
    flange(b, p, [c.motor, ye + re + 0.03, zs], 'y', cr * 1.24, 0.026, 8);
    // discharge: back over the top, down behind the evaporator, into the condenser
    const dr = Math.max(0.036, cr * 0.24);
    const zb = back + dr + 0.024;
    const dx = c.f2 + cr * 0.3;
    pipe(
      b,
      p,
      [
        [dx, cy, zs - cr * 0.6],
        [dx, cy, zb],
        [dx, yc + rc * 0.35, zb],
        [dx, yc + rc * 0.35, zs - rc * 0.7],
      ],
      dr,
      dr * 2.4,
      round + 2,
      arc + 1,
    );
    flange(b, p, [dx, cy, zs - cr * 0.98], 'z', dr * 3.1, 0.022, 6);
    flange(b, p, [dx, (cy + ye) / 2, zb], 'y', Math.min(dr * 2.9, 2 * (zb - back) - 0.004), 0.034, 6);
    // muffler
    b.cyl(p, dr * 1.32, dr * 1.32, re * 0.9, 24, [dx, ye - re * 0.2, zb]);
    // liquid injection and oil lines
    pipe(
      b,
      copper(),
      [
        [c.f1 + 0.08, cy - cr * 0.5, zs + cr * 0.7],
        [c.f1 + 0.08, cy - cr * 0.5, zs + cr * 1.15],
        [c.f1 + 0.08, ye + re * 0.9, zs + cr * 1.15],
        [c.f1 + 0.08, ye + re * 0.86, zs + re * 0.4],
      ],
      0.008,
      0.03,
      8,
      4,
    );
    // terminal box on the motor, with its whip to the cabinet
    const tw = clen * 0.34;
    const th = Math.min(cr * 0.8, h - 0.03 - (cy + cr * 0.75));
    if (th > 0.05) {
      b.bevel(white(), tw, th, cr * 1.2, 0.006, [c.motor, cy + cr * 0.75 + th / 2, zs + cr * 0.15], undefined, true);
      for (const sx of [-1, 1]) b.cyl(conduit(), 0.007, 0.007, 0.006, 8, [c.motor + sx * tw * 0.44, cy + cr * 0.75 + th + 0.002, zs + cr * 0.55]);
    }
    const wy = cy + cr * 0.35;
    pipe(
      b,
      blackPlastic(),
      [
        [c.motor + tw * 0.2, wy, zs + cr * 0.7],
        [c.motor + tw * 0.2, wy, cab.z - cab.d * 0.1],
        [c.motor + tw * 0.2, cab.y + cab.h / 2 - 0.02, cab.z - cab.d * 0.1],
      ],
      0.026,
      0.09,
      round,
      arc,
    );
  }

  // liquid line along the front: condenser outlet, driers, sight glass, expansion valve, evaporator inlet
  const zl = zs + rc + 0.075;
  const yl = yc - rc * 0.1;
  const xa = x0 + len * 0.27;
  const xb = x1 - len * 0.27;
  const lr = 0.021;
  for (const [s, x] of [
    [1, xa],
    [-1, xb],
  ] as const) {
    const inner = (xa + xb) / 2 - s * 0.13;
    pipe(
      b,
      copper(),
      [
        [x - s * 0.18, yc + rc * 0.5, zs + rc * 0.8],
        [x - s * 0.18, yc + rc * 0.5, zl],
        [x - s * 0.18, yl, zl],
        [inner, yl, zl],
      ],
      lr,
      0.07,
      round,
      arc,
    );
    b.cyl(p, lr * 1.9, lr * 2.3, 0.03, 18, [x - s * 0.18, yc + rc * 0.5, zs + rc * 0.88], along('z'));
    const drier = Math.min(0.3, Math.abs(inner - x) * 0.5);
    const dx = x + s * drier * 0.55;
    b.cyl(blackPlastic(), 0.052, 0.052, drier, 26, [dx, yl, zl], along('x'));
    for (const e of [-1, 1]) {
      b.cyl(brass(), 0.03, 0.045, 0.03, 20, [dx + e * (drier / 2 + 0.014), yl, zl], [0, 0, (-e * Math.PI) / 2]);
      b.cyl(brushedSteel(), 0.0545, 0.0545, 0.012, 20, [dx + e * drier * 0.4, yl, zl], along('x'));
    }
    // ball valve before the drier
    const vx = x - s * 0.07;
    b.bevel(brass(), 0.07, 0.055, 0.055, 0.012, [vx, yl, zl]);
    b.cyl(brass(), 0.011, 0.011, 0.03, 10, [vx, yl + 0.04, zl]);
    b.box(blackPlastic(), 0.11, 0.009, 0.018, [vx + s * 0.03, yl + 0.056, zl]);
    // sight glass
    b.cyl(brass(), 0.027, 0.027, 0.04, 18, [inner - s * 0.05, yl, zl + 0.012], along('z'));
    b.circle(glass(), 0.017, 18, [inner - s * 0.05, yl, zl + 0.0328]);
    // clamp to the shell
    b.box(conduit(), 0.03, 0.03, zl - zs - rc * 0.94, [x + s * 0.02 - s * 0.14, yl, (zl + zs + rc * 0.94) / 2]);
  }
  {
    const m = (xa + xb) / 2;
    b.cyl(brass(), 0.03, 0.03, 0.27, 18, [m, yl, zl], along('x'));
    // expansion valve with its motor head, on the riser to the evaporator
    const ey = (yc + rc + ye - re) / 2 + 0.005;
    pipe(
      b,
      copper(),
      [
        [m, yl, zl],
        [m, ey + 0.03, zl],
        [m, ye - re * 0.45, zl],
        [m, ye - re * 0.45, zs + re * 0.8],
      ],
      lr * 1.15,
      0.05,
      round,
      arc,
    );
    b.bevel(brass(), 0.075, 0.085, 0.07, 0.012, [m, ey - 0.01, zl]);
    b.cyl(blackPlastic(), 0.036, 0.036, 0.075, 22, [m + 0.082, ey - 0.01, zl], along('x'));
  }

  // relief valves, one on each shell, with the outlet up for the vent pipe
  const rv = (x: number, y: number, z: number, out: number) => {
    b.cyl(brass(), 0.02, 0.02, 0.05, 14, [x, y + 0.025, z]);
    b.cyl(brass(), 0.027, 0.027, 0.035, 6, [x, y + 0.062, z]);
    b.cyl(brass(), 0.021, 0.023, 0.07, 16, [x, y + 0.112, z]);
    b.cyl(brass(), 0.015, 0.015, 0.05, 14, [x + out * 0.035, y + 0.068, z], along('x'));
    sheet.put(b, 'relief', [x, y + 0.112, z + 0.0245]);
  };
  rv(x1 - 0.16, ye + re - 0.004, zs, 1);
  if (yc + rc + 0.15 < ye) rv(x1 - 0.12, yc + rc * 0.9, zs + rc * 0.4, 1);
  else {
    // no headroom between the shells: the condenser valve stands on a side nozzle
    b.cyl(p, 0.02, 0.02, 0.08, 14, [x1 - 0.16, yc + rc * 0.45, zs + rc + 0.0], along('z'));
    rv(x1 - 0.16, yc + rc * 0.45, zs + rc + 0.045, 1);
  }

  // control and starter cabinet on brackets from the condenser
  const w = white();
  const { x, y, z } = cab;
  const zf = z + cab.d / 2;
  const bottom = y - cab.h / 2;
  b.bevel(w, cab.w, cab.h, cab.d, 0.006, [x, y, z], undefined, true);
  const doors = 3;
  const dw = cab.w / doors;
  for (let i = 0; i < doors; i++) {
    const cx = x - cab.w / 2 + dw * (i + 0.5);
    b.bevel(w, dw - 0.008, cab.h - 0.02, 0.018, 0.004, [cx, y, zf + 0.009]);
    for (const f of [0.12, 0.88]) {
      b.cyl(blackPlastic(), 0.011, 0.011, 0.008, 16, [cx + dw / 2 - 0.035, bottom + cab.h * f, zf + 0.021], along('z'));
      b.box(brushedSteel(), 0.003, 0.012, 0.001, [cx + dw / 2 - 0.035, bottom + cab.h * f, zf + 0.0258]);
      b.cyl(brushedSteel(), 0.006, 0.006, 0.06, 10, [cx - dw / 2 + 0.006, bottom + cab.h * f, zf + 0.02]);
    }
  }
  const mid = x;
  sheet.put(b, 'plate', [x - cab.w * 0.34, y + cab.h * 0.32, zf + 0.0195]);
  sheet.put(b, 'volt', [mid - dw * 0.18, y + cab.h * 0.36, zf + 0.0195]);
  sheet.put(b, 'main', [mid + dw * 0.18, y + 0.09, zf + 0.0195]);
  // main disconnect: a knob without a pointer, because the document has no switch here whose position could be shown
  b.bevel(blackPlastic(), 0.09, 0.09, 0.012, 0.004, [mid + dw * 0.18, y, zf + 0.024]);
  b.cyl(blackPlastic(), 0.035, 0.038, 0.02, 28, [mid + dw * 0.18, y, zf + 0.04], along('z'));
  b.cyl(blackPlastic(), 0.03, 0.033, 0.023, 28, [mid + dw * 0.18, y, zf + 0.0605], along('z'));
  // louvers of the starter section
  for (const lx of [x - cab.w / 2 + dw * 0.5, mid - dw * 0.18])
    for (let i = 0; i < 9; i++) {
      const ly = bottom + 0.09 + i * 0.02;
      tintBox(b, '#2b2e30', dw * 0.42, 0.007, 0.001, [lx, ly, zf + 0.0187]);
      b.box(w, dw * 0.42 + 0.01, 0.004, 0.009, [lx, ly + 0.006, zf + 0.0215], [0.5, 0, 0]);
    }
  // legs of the cabinet
  for (const s of [-1, 1]) {
    const lx = x + s * cab.w * 0.4;
    b.box(p, 0.05, 0.05, z + cab.d / 2 - 0.02 - zs, [lx, bottom - 0.026, (z + cab.d / 2 - 0.02 + zs) / 2]);
    b.box(p, 0.045, bottom - 0.05 - yc, 0.045, [lx, (bottom - 0.05 + yc) / 2, zs + re + 0.028]);
    b.box(p, 0.045, 0.045, re - rc * 0.4 + 0.05, [lx, yc, zs + rc * 0.4 + (re - rc * 0.4 + 0.05) / 2]);
  }
  // cable trough from the cabinet over the evaporator
  b.box(conduit(), 0.09, 0.05, z - cab.d / 2 - zs - re * 0.2, [x - cab.w * 0.22, y + cab.h * 0.1, (z - cab.d / 2 + zs + re * 0.2) / 2]);
  if (front) {
    // display bezel
    b.bevel(blackPlastic(), 0.236, 0.176, 0.014, 0.005, [x + dw, y + cab.h * 0.2, zf + 0.025]);
    // supply conduit
    const px = x + cab.w * 0.4;
    const pz = z - cab.d * 0.15;
    const cr2 = 0.052;
    b.cyl(conduit(), cr2 * 1.3, cr2 * 1.3, 0.03, 8, [px, y + cab.h / 2 + 0.015, pz]);
    b.cyl(conduit(), cr2, cr2, h - y - cab.h / 2, 24, [px, (h + y + cab.h / 2) / 2, pz]);
  }
}

function fixed(b: Batch, l: ChillerLayout, f: LoadFacts) {
  const sheet = labels(f, l);
  const h = l.size[1];
  if (!l.twin) return machine(b, l, sheet, h, true);
  b.push([0, 0, l.w / 2]);
  machine(b, l, sheet, h, true);
  b.pop();
  // the rear machine is turned round, so that its cabinet can be reached; its nozzles meet the same headers
  b.push([0, 0, -l.w / 2], [0, Math.PI, 0]);
  machine(b, rearMachine(l), sheet, h, false);
  b.pop();
  headers(b, l);
}

export const chillerParts = (l: ChillerLayout, f: LoadFacts) => built(`chiller|${JSON.stringify([l, f])}`, (b) => fixed(b, l, f));

export function Chiller({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const view = useNode(id);
  const model = useSession((s) => s.model);
  const now = supplyOfLoad(view);
  const l = useMemo(() => chillerLayout(model, id), [model, id]);
  const facts = useMemo(() => loadFacts(model, id), [model, id]);
  const parts = useMemo(() => chillerParts(l, facts), [l, facts]);
  const { cab } = l;
  const z = cab.z + frontZ(l) + cab.d / 2;
  const at: V3 = [cab.x + cab.w / 3, cab.y + cab.h * 0.2 + 0.008, z + 0.0332];
  const lamp = now === 'unknown' ? unknownLens() : lampMaterial('#e9f2ff', now === 'live');
  const lampPart = useMemo(
    () => built(`chiller-lamp|${cab.x}|${cab.y}|${z}|${now}`, (b) => void b.disc(lamp, 0.006, 0.006, 14, [cab.x + cab.w / 3 + 0.098, cab.y + cab.h * 0.2 - 0.077, z + 0.033])),
    [cab, z, now, lamp],
  );
  return (
    <Pick id={id}>
      <Parts parts={parts} />
      <Parts parts={lampPart} shadows={false} />
      <WorkScreen view={view} f={facts} w={0.208} h={0.136} at={at} />
    </Pick>
  );
}
