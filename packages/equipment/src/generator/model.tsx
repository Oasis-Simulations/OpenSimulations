import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GEN_RUNNING, type SwitchPos } from '@openline3d/core';
import {
  bezelMaterial,
  blackPlastic,
  brushedSteel,
  built,
  buttonRed,
  coatedMaterial,
  darkSteel,
  fitText,
  HitBox,
  once,
  Parts,
  Pick,
  plateMaterial,
  printMaterial,
  Screen,
  signMaterial,
  textMaterial,
  useDamped,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { useNode, useSession } from '@openline3d/session';
import { cavity, exhaustSteel, grime, groundPad, hexBolts, louvers, padlock } from '../shared/steelwork';
import { unknownLens } from '../shared/known';
import { LabelSheet } from '../shared/labelSheet';
import { positionFlag } from '../shared/critical/Breaker';
import { drawNotKnown } from '../shared/critical/hmi';
import { genLayout, LUG, RIB, type Bay, type GenLayout, type Spot } from './layout';
import { drawController, engineKnown, readController, type Reading } from './screen';
import { enclosureFor } from './sizes';
import { ratingOf, type GeneratorProps } from './spec';

const paint = () => coatedMaterial('#c6c7bf', 0.5, 0.12, 0.6);
const trim = () => coatedMaterial('#a9aba4', 0.54, 0.15, 0.55);
const tankPaint = () => coatedMaterial('#43484b', 0.55, 0.2, 0.7);
const skidPaint = () => coatedMaterial('#34383b', 0.55, 0.2, 0.65);
const YELLOW = '#e5c21a';
const RED = '#c62828';
const cover = () =>
  once('gen-cover', () => new THREE.MeshStandardMaterial({ color: '#dfe7ec', roughness: 0.08, transparent: true, opacity: 0.12, envMapIntensity: 1.4, depthWrite: false }));

/** Depth of the inlet and outlet openings behind the wall panels. */
const DEEP = 0.14;
const SKIN = 0.024;
const LEAF = 0.012;

// ---------------------------------------------------------------- walls

/** Round lift-and-turn latch in a dished cup, with its key cylinder. */
function latch(b: Batch, x: number, y: number, z: number) {
  b.disc(brushedSteel(), 0.052, 0.005, 32, [x, y, z + 0.0025]);
  b.disc(darkSteel(), 0.043, 0.002, 32, [x, y, z + 0.0058]);
  b.bevel(brushedSteel(), 0.022, 0.07, 0.01, 0.004, [x, y, z + 0.011]);
  b.disc(brushedSteel(), 0.007, 0.004, 14, [x, y + 0.026, z + 0.0175]);
}

function hinge(b: Batch, x: number, y: number, z: number) {
  b.bevel(brushedSteel(), 0.075, 0.09, 0.005, 0.002, [x, y, z + 0.0025]);
  b.cyl(brushedSteel(), 0.0085, 0.0085, 0.1, 14, [x, y, z + 0.009]);
  hexBolts(
    b,
    brushedSteel(),
    [-1, 1].flatMap((s) => [-1, 1].map((t): V3 => [x + s * 0.026, y + t * 0.03, z + 0.005])),
    0.0045,
  );
}

/** A wall panel between two seams, with the bolt rows that hold it to the frame. */
function skin(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number, bolts = true) {
  const w = x1 - x0 - 0.006;
  const h = y1 - y0 - 0.006;
  if (w < 0.02 || h < 0.02) return;
  b.bevel(paint(), w, h, SKIN, 0.003, [(x0 + x1) / 2, (y0 + y1) / 2, z - SKIN / 2], undefined, true);
  if (!bolts) return;
  const n = Math.max(2, Math.round(h / 0.55) + 1);
  const pts: V3[] = [];
  for (const x of [x0 + 0.03, x1 - 0.03]) for (let i = 0; i < n; i++) pts.push([x, y0 + 0.05 + ((h - 0.1) * i) / (n - 1), z]);
  hexBolts(b, trim(), pts, 0.0065);
}

function door(b: Batch, bay: Bay, l: GenLayout, z: number) {
  const { x0, x1 } = bay;
  const y0 = l.y0 + 0.02;
  const w = x1 - x0 - 0.012;
  const h = l.doorTop - y0;
  const x = (x0 + x1) / 2;
  const y = y0 + h / 2;
  b.box(cavity(), w + 0.01, h + 0.01, 0.004, [x, y, z - 0.004]);
  b.bevel(paint(), w, h, LEAF, 0.004, [x, y, z + LEAF / 2], undefined, true);
  const hx = bay.hinge < 0 ? x0 + 0.004 : x1 - 0.004;
  for (const f of h > 1.4 ? [0.12, 0.5, 0.88] : [0.16, 0.84]) hinge(b, hx, y0 + h * f, z + LEAF);
  latch(b, bay.hinge < 0 ? x1 - 0.085 : x0 + 0.085, y0 + h * 0.47, z + LEAF);
}

/** One long wall in a frame that faces +z. `bays` run left to right in that frame. */
function longWall(b: Batch, l: GenLayout, bays: readonly Bay[]) {
  const { y0, y1, doorTop } = l;
  for (const bay of bays) {
    const w = bay.x1 - bay.x0;
    const x = (bay.x0 + bay.x1) / 2;
    if (bay.use === 'louver') {
      const m = Math.min(0.07, w * 0.13);
      const h = y1 - y0;
      skin(b, bay.x0, bay.x0 + m, y0, y1, 0, false);
      skin(b, bay.x1 - m, bay.x1, y0, y1, 0, false);
      skin(b, bay.x0 + m, bay.x1 - m, y1 - m, y1, 0, false);
      skin(b, bay.x0 + m, bay.x1 - m, y0, y0 + m, 0, false);
      const n = Math.max(3, Math.round(h / 0.4));
      hexBolts(
        b,
        trim(),
        [-1, 1].flatMap((s) => Array.from({ length: n }, (_, i): V3 => [x + s * (w / 2 - m / 2), y0 + 0.06 + ((h - 0.12) * i) / (n - 1), 0])),
        0.0065,
      );
      b.push([x, (y0 + y1) / 2, -0.012]);
      louvers(b, trim(), w - 2 * m + 0.004, h - 2 * m, { depth: 0.1, pitch: 0.082 });
      b.pop();
      if (w > 0.9) b.box(trim(), 0.03, h - 2 * m, 0.03, [x, (y0 + y1) / 2, -0.004]);
      continue;
    }
    if (bay.use === 'door') {
      door(b, bay, l, 0);
      skin(b, bay.x0, bay.x1, doorTop + 0.004, y1, 0, false);
      if (y1 - doorTop > 0.5)
        hexBolts(
          b,
          trim(),
          [-1, 1].flatMap((s) => [doorTop + 0.09, y1 - 0.05].map((yy): V3 => [x + s * (w / 2 - 0.03), yy, 0])),
          0.0065,
        );
    } else {
      // sheets come in widths a crew can carry
      const n = Math.ceil(w / 1.3);
      for (let i = 0; i < n; i++) skin(b, bay.x0 + (w * i) / n, bay.x0 + (w * (i + 1)) / n, y0, y1, 0);
    }
  }
  // rain gutter over each run of doors
  let i = 0;
  while (i < bays.length) {
    if (bays[i]!.use !== 'door') {
      i++;
      continue;
    }
    let j = i;
    while (bays[j + 1]?.use === 'door') j++;
    const x0 = bays[i]!.x0;
    const x1 = bays[j]!.x1;
    b.box(paint(), x1 - x0, 0.004, 0.034, [(x0 + x1) / 2, doorTop + 0.022, 0.017], [0.18, 0, 0]);
    b.box(paint(), x1 - x0, 0.018, 0.004, [(x0 + x1) / 2, doorTop + 0.012, 0.034]);
    i = j + 1;
  }
}

/** Alternator end (inlet) and radiator end (service panel), in a frame that faces +z. */
function endWall(b: Batch, l: GenLayout, which: 'inlet' | 'radiator') {
  const half = l.zf - SKIN - 0.002;
  const { y0, y1 } = l;
  const w = half * 2;
  if (which === 'inlet') {
    const m = Math.min(0.16, w * 0.16);
    const ly0 = y0 + (y1 - y0) * 0.46;
    skin(b, -half, half, y0, ly0, 0);
    skin(b, -half, -half + m, ly0, y1, 0, false);
    skin(b, half - m, half, ly0, y1, 0, false);
    skin(b, -half + m, half - m, y1 - 0.1, y1, 0, false);
    b.push([0, (ly0 + y1 - 0.1) / 2, -0.012]);
    louvers(b, trim(), w - 2 * m + 0.004, y1 - 0.1 - ly0, { depth: 0.1, pitch: 0.082 });
    b.pop();
    return;
  }
  const t = w / 3;
  for (let i = 0; i < 3; i++) skin(b, -half + i * t, -half + (i + 1) * t, y0, y1, 0);
  // bolted service panel for the radiator core and the fan
  const ph = (y1 - y0) * 0.5;
  b.bevel(paint(), w * 0.5, ph, 0.006, 0.002, [0, y0 + ph / 2 + 0.06, 0.003], undefined, true);
  hexBolts(
    b,
    trim(),
    [-1, 1].flatMap((s) => [0.08, 0.5, 0.92].map((f): V3 => [s * (w * 0.25 - 0.025), y0 + 0.06 + ph * f, 0.006])),
    0.0065,
  );
}

// ---------------------------------------------------------------- roof

function roof(b: Batch, l: GenLayout) {
  const plenum = l.bays[l.bays.length - 1]!;
  const { xe, zf, y1 } = l;
  const over = 0.02;
  const rx0 = -xe - 0.012;
  const len = plenum.x0 - rx0;
  const rise = zf * 0.035;
  const slope = Math.atan2(rise, zf + over);
  const half = Math.hypot(rise, zf + over);
  // crowned sheet, joints capped by a rib every panel width
  for (const s of [-1, 1]) {
    b.box(paint(), len, 0.016, half, [rx0 + len / 2, y1 + 0.008 + rise / 2, (s * (zf + over)) / 2], [s * slope, 0, 0], true);
    b.box(paint(), len, 0.05, 0.004, [rx0 + len / 2, y1 - 0.009, s * (zf + over)]);
  }
  const ribs = l.bays.slice(0, -1).map((x) => x.x0);
  for (const x of [...ribs, plenum.x0 - 0.02])
    for (const s of [-1, 1]) b.box(paint(), 0.05, 0.012, half - 0.01, [Math.max(x, rx0 + 0.026), y1 + 0.021 + rise / 2, (s * (zf + over)) / 2], [s * slope, 0, 0]);
  b.box(paint(), len, 0.01, 0.07, [rx0 + len / 2, y1 + 0.022 + rise, 0]);
  // gable infill under the crown at the inlet end
  const g = zf + over;
  const gable = new THREE.ExtrudeGeometry(
    new THREE.Shape([new THREE.Vector2(-g, -0.03), new THREE.Vector2(g, -0.03), new THREE.Vector2(g, 0), new THREE.Vector2(0, rise), new THREE.Vector2(-g, 0)]),
    {
      depth: 0.01,
      bevelEnabled: false,
    },
  );
  b.add(gable, paint(), [rx0 + 0.002, y1 + 0.002, 0], [0, Math.PI / 2, 0]);
  gable.dispose();

  // upward discharge: a curbed opening with a walk-proof grid, louvered scoop dark below
  const px = (plenum.x0 + plenum.x1) / 2;
  const pw = plenum.x1 - plenum.x0;
  const c = 0.05;
  for (const s of [-1, 1]) {
    b.box(paint(), pw, 0.05, c, [px, y1 + 0.02, s * (zf - c / 2 + 0.005)], undefined, true);
    b.box(paint(), c, 0.05, 2 * zf - 2 * c, [px + s * (pw / 2 - c / 2), y1 + 0.02, 0], undefined, true);
  }
  const gw = pw - 2 * c;
  const gd = 2 * zf - 2 * c;
  const pitch = l.L < 3 ? 0.05 : 0.075;
  const nx = Math.round(gw / pitch);
  const nz = Math.round(gd / pitch);
  for (let i = 1; i < nx; i++) b.box(brushedSteel(), 0.005, 0.022, gd, [px - gw / 2 + (gw * i) / nx, y1 + 0.024, 0]);
  for (let i = 1; i < nz; i++) b.box(brushedSteel(), gw, 0.005, 0.005, [px, y1 + 0.034, -gd / 2 + (gd * i) / nz]);
  // turning vanes seen through the grid
  for (let i = 0; i < 4; i++) b.box(trim(), 0.006, 0.34, gd, [px - gw / 2 + gw * (0.2 + i * 0.22), y1 - 0.24, 0], [0, 0, -0.5]);
  // radiator cap hatch
  if (l.L > 2.5) {
    const hx = plenum.x0 - 0.26;
    b.push([hx, y1 + 0.03 + rise * 0.55, zf * 0.45], [slope, 0, 0]);
    b.bevel(paint(), 0.3, 0.012, 0.34, 0.003, [0, 0.004, 0], undefined, true);
    for (const x of [-0.12, 0.12]) for (const z of [-0.14, 0.14]) b.cyl(trim(), 0.007, 0.007, 0.006, 6, [x, 0.013, z]);
    b.pop();
  }
  // lifting eyes at the frame posts of sets that are lifted by the roof frame
  if (l.L > 5)
    for (const x of [-xe + 0.35, plenum.x0 - 0.12])
      for (const s of [-1, 1]) {
        b.box(darkSteel(), 0.12, 0.09, 0.014, [x, y1 + 0.052, s * (zf - 0.05)]);
        b.torus(darkSteel(), 0.03, 0.009, [x, y1 + 0.1, s * (zf - 0.05)]);
      }
}

/** The height of the set is that of its shut rain cap. */
const CAP = 0.012;
const pipeTop = (l: GenLayout) => l.H - CAP;

/** Exhaust outlet through the discharge grid. The rain cap itself moves, so it is drawn live. */
function stacks(b: Batch, l: GenLayout) {
  for (const s of l.stacks) {
    const top = pipeTop(l);
    const y0 = l.y1 - 0.4;
    b.cyl(exhaustSteel(), s.r, s.r, top - y0, 28, [s.x, (top + y0) / 2, s.z], undefined, true);
    b.cyl(cavity(), s.r * 0.93, s.r * 0.93, 0.004, 24, [s.x, top - 0.03, s.z]);
    b.torus(exhaustSteel(), s.r, 0.004, [s.x, top, s.z], [Math.PI / 2, 0, 0]);
    // clamp band and the cap's hinge bracket
    b.cyl(brushedSteel(), s.r + 0.004, s.r + 0.004, 0.022, 28, [s.x, top - 0.026, s.z]);
    b.box(brushedSteel(), 0.03, 0.03, 0.02, [s.x + s.r + 0.012, top - 0.012, s.z]);
  }
}

// ---------------------------------------------------------------- base

function base(b: Batch, l: GenLayout) {
  const { L, zf, xe, tank, skid } = l;
  const tz = zf + 0.018;
  b.box(tankPaint(), L - 0.004, tank - 0.02, 2 * tz - 0.05, [0, 0.01 + (tank - 0.02) / 2, 0], undefined, true);
  for (const y of [0.012, tank - 0.012]) b.box(tankPaint(), L, 0.02, 2 * tz, [0, y, 0], undefined, true);
  // formed stiffeners
  for (const x of l.ribs.rear) b.box(tankPaint(), RIB, tank - 0.044, 0.024, [x, tank / 2, -(tz - 0.014)]);
  for (const x of l.ribs.front) b.box(tankPaint(), RIB, tank - 0.044, 0.024, [x, tank / 2, tz - 0.014]);
  for (const s of [-1, 1]) for (const z of [-0.6, 0, 0.6]) b.box(tankPaint(), 0.02, tank - 0.044, 0.05, [s * (L / 2 - 0.01), tank / 2, z * tz]);
  // skid rail between the tank and the walls, with a drip flashing
  b.box(skidPaint(), 2 * xe - 0.02, skid, 2 * zf - 0.06, [0, tank + skid / 2, 0], undefined, true);
  for (const y of [tank + 0.008, tank + skid - 0.008]) b.box(skidPaint(), 2 * xe, 0.014, 2 * zf - 0.012, [0, y, 0]);
  const pads: V3[] = [];
  const n = l.ribs.rear.length - 1;
  for (let i = 0; i <= n; i++) pads.push([-xe + 0.12 + ((2 * xe - 0.24) * i) / n, tank + skid / 2, 0]);
  for (const s of [-1, 1]) {
    b.push([0, 0, s * (zf - 0.03)], s < 0 ? [0, Math.PI, 0] : undefined);
    hexBolts(b, brushedSteel(), pads, 0.009);
    // lifting lugs near both ends
    for (const x of l.lugs) {
      b.bevel(skidPaint(), LUG, Math.min(0.16, tank * 0.4), 0.02, 0.006, [x, tank - Math.min(0.08, tank * 0.2) - 0.03, 0.055]);
      b.disc(cavity(), 0.028, 0.002, 24, [x, tank - 0.1, 0.0665]);
      b.torus(skidPaint(), 0.03, 0.004, [x, tank - 0.1, 0.066]);
    }
    groundPad(b, [s * l.ground, Math.min(0.2, tank * 0.5), 0.048], 0);
    b.pop();
  }
}

/** Fill box and level gauge let into the tank side. The needle is drawn live. */
function fuelStation(b: Batch, ls: LabelSheet, l: GenLayout) {
  const f = l.fuel;
  b.push([f.x, f.y, l.zf - 0.01]);
  b.box(cavity(), f.w - 0.03, f.h - 0.03, 0.003, [0, 0, 0.003]);
  for (const s of [-1, 1]) {
    b.box(tankPaint(), 0.02, f.h, 0.034, [s * (f.w / 2 - 0.01), 0, 0.014]);
    b.box(tankPaint(), f.w - 0.04, 0.02, 0.034, [0, s * (f.h / 2 - 0.01), 0.014]);
  }
  b.box(tankPaint(), 0.012, f.h - 0.04, 0.03, [0.02, 0, 0.012]);
  // lockable fill cap on its neck
  const r = Math.min(0.05, f.h * 0.26);
  const fx = -f.w * 0.26;
  b.disc(brushedSteel(), r * 0.8, 0.02, 28, [fx, 0, 0.01]);
  ls.disc(b, YELLOW, r, 0.018, 28, [fx, 0, 0.026]);
  ls.bevel(b, YELLOW, r * 1.5, r * 0.4, 0.012, 0.003, [fx, 0, 0.041]);
  // dial
  const g = gaugeR(f);
  b.disc(brushedSteel(), g + 0.008, 0.02, 36, [f.w * 0.26, 0.012, 0.01]);
  ls.round(b, fuelDial(), g, [f.w * 0.26, 0.012, 0.0212]);
  b.pop();
}
const gaugeR = (f: Spot) => Math.min(0.055, f.h * 0.28);
const fuelDial = () =>
  printMaterial('gen-fuel-dial', 0.11, 0.11, (g, W) => {
    g.fillStyle = '#a7adb2';
    g.fillRect(0, 0, W, W);
    g.translate(W / 2, W / 2);
    g.fillStyle = '#f3f2ea';
    g.beginPath();
    g.arc(0, 0, W * 0.48, 0, 7);
    g.fill();
    for (let i = 0; i <= 8; i++) {
      const a = needleAngle((i / 8) * 100);
      g.save();
      g.rotate(-a);
      g.fillStyle = i <= 1 ? '#c62828' : '#17191b';
      const major = i % 2 === 0;
      g.fillRect(-W * (major ? 0.012 : 0.006), -W * 0.44, W * (major ? 0.024 : 0.012), W * (major ? 0.1 : 0.06));
      g.restore();
    }
    g.fillStyle = '#17191b';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [t, p] of [
      ['E', 0],
      ['1/2', 50],
      ['F', 100],
    ] as const) {
      const a = needleAngle(p);
      fitText(g, t, -Math.sin(a) * W * 0.26, -Math.cos(a) * W * 0.26, W * 0.2, W * 0.12, 800);
    }
    fitText(g, 'DIESEL', 0, W * 0.27, W * 0.4, W * 0.085, 700);
  });
/** Rotation about +z of a needle that points up at half full. */
const needleAngle = (pct: number) => ((50 - Math.min(100, Math.max(0, pct))) / 100) * (Math.PI * 1.35);

// ---------------------------------------------------------------- front details

function controlDoor(b: Batch, ls: LabelSheet, l: GenLayout, p: Printed) {
  const c = l.ctrl;
  const z = LEAF;
  b.push([c.x, c.y, z]);
  // weather hood round the controller, with a hinged clear cover
  const t = 0.016;
  for (const s of [-1, 1]) {
    b.box(trim(), t, c.h, 0.036, [s * (c.w / 2 - t / 2), 0, 0.018], undefined, true);
    b.box(trim(), c.w - 2 * t, t, 0.036, [0, s * (c.h / 2 - t / 2), 0.018], undefined, true);
  }
  b.box(trim(), c.w + 0.03, 0.004, 0.05, [0, c.h / 2 + 0.004, 0.022], [0.14, 0, 0]);
  b.box(darkSteel(), c.w - 2 * t, c.h - 2 * t, 0.004, [0, 0, 0.002]);
  const m = module(c);
  b.bevel(bezelMaterial(), m.w, m.h, 0.018, 0.005, [0, 0, 0.012]);
  b.box(blackPlastic(), m.sw + 0.012, m.sh + 0.012, 0.002, [0, m.sy, 0.0215]);
  // keys: stop, manual, auto, start
  const keys = [
    ['STOP', '#b3261e'],
    ['MAN', '#4a4f54'],
    ['AUTO', '#4a4f54'],
    ['START', '#2f8f5b'],
  ] as const;
  const kw = m.w / 5.2;
  keys.forEach(([text, color], i) => {
    const x = (i - 1.5) * (m.w / 4.3);
    ls.bevel(b, color, kw, m.h * 0.15, 0.004, 0.0015, [x, -m.h * 0.27, 0.0225]);
    ls.add(b, textMaterial(text, kw, m.h * 0.07, '#26292c', '#d9dcdc', 700), kw, m.h * 0.07, [x, -m.h * 0.41, 0.0213], { d: 0 });
  });
  b.pop();

  // emergency stop on its yellow plate, where a hand finds it without opening the door
  const ey = c.y - c.h / 2 - 0.12;
  b.push([c.x, ey, z]);
  ls.disc(b, YELLOW, 0.045, 0.004, 36, [0, 0, 0.002]);
  b.disc(blackPlastic(), 0.026, 0.014, 24, [0, 0, 0.011]);
  ls.disc(b, RED, 0.021, 0.014, 28, [0, 0, 0.024]);
  ls.disc(b, RED, 0.021, 0.006, 28, [0, 0, 0.034], 0.016);
  ls.add(b, textMaterial('EMERGENCY STOP', 0.13, 0.02, '#e5c21a', '#111'), 0.13, 0.02, [0, -0.062, 0], { back: '#e5c21a' });
  b.pop();
  const sh = Math.min(0.1, ey - 0.08 - (l.y0 + 0.06));
  if (sh > 0.05) ls.add(b, signMaterial('WARNING', ['Engine can start without warning', 'Hearing protection required'], sh * 2, sh), sh * 2, sh, [c.x, ey - 0.082 - sh / 2, z]);

  const pl = l.plate;
  ls.add(b, plateMaterial([p.tag, p.line1, p.line2].filter(Boolean), pl.w, pl.h, '#17191b', '#f1f1ec', 0.46), pl.w, pl.h, [pl.x, pl.y, z], { d: 0.003, back: '#17191b' });
  hexBolts(
    b,
    brushedSteel(),
    [-1, 1].map((s): V3 => [pl.x + s * (pl.w / 2 - 0.012), pl.y, z + 0.003]),
    0.003,
  );
}

/** Controller face proportions inside its hood. */
function module(c: Spot) {
  const w = c.w * 0.82;
  const h = c.h * 0.84;
  return { w, h, sw: w * 0.86, sh: h * 0.6, sy: h * 0.15 };
}

/** Door cut-out for one output breaker: escutcheon, toggle slot and tag. Its handle and flag are live. */
function breakerCell(b: Batch, ls: LabelSheet, c: Spot, lines: string[] | null) {
  b.push([c.x, c.y, LEAF]);
  b.bevel(trim(), c.w, c.h, 0.026, 0.004, [0, 0, 0.013], undefined, true);
  for (const y of [-c.h * 0.36, c.h * 0.36]) b.cyl(brushedSteel(), 0.005, 0.005, 0.04, 10, [-c.w / 2 - 0.004, y, 0.018]);
  b.disc(brushedSteel(), 0.011, 0.006, 20, [c.w / 2 - 0.022, 0, 0.029]);
  b.box(darkSteel(), 0.012, 0.003, 0.001, [c.w / 2 - 0.022, 0, 0.0327]);
  const lw = c.w * 0.86;
  const lh = c.h * 0.2;
  if (lines) {
    b.bevel(blackPlastic(), c.w * 0.5, c.h * 0.42, 0.008, 0.002, [-c.w * 0.04, -c.h * 0.12, 0.03]);
    b.box(cavity(), c.w * 0.13, c.h * 0.22, 0.002, [-c.w * 0.04, -c.h * 0.16, 0.035]);
    ls.add(b, plateMaterial(lines, lw, lh, '#f1f1ec', '#121417', 0.52), lw, lh, [0, c.h * 0.33, 0.026]);
  } else ls.add(b, plateMaterial(['GENERATOR', 'LOAD CONNECTIONS'], lw, lh), lw, lh, [0, c.h * 0.3, 0.026]);
  ls.add(b, signMaterial('DANGER', ['Hazardous voltage'], lw * 0.8, c.h * 0.14), lw * 0.8, c.h * 0.14, [0, lines ? -c.h * 0.41 : -c.h * 0.06, 0.026]);
  b.pop();
}

interface Printed extends GeneratorProps {
  tag: string;
  line1: string;
  line2: string;
}

function shell(key: string, l: GenLayout, p: Printed, cells: (string[] | null)[]) {
  return built(key, (b) => {
    // the dial and the notice of a small set do not fit on half of this, and each label off the sheet is a draw call
    const ls = new LabelSheet(2048, 2048);
    const plenum = l.bays[l.bays.length - 1]!;
    const { xe, zf, y0, y1 } = l;
    // dark core: what shows through seams, louvers and the discharge grid
    const cx1 = plenum.x0 + 0.03;
    b.box(cavity(), cx1 + xe - DEEP, y1 - y0, 2 * (zf - DEEP), [(cx1 - xe + DEEP) / 2, (y0 + y1) / 2, 0], undefined, true);
    b.box(cavity(), plenum.x1 - plenum.x0 - 0.04, y1 - y0 - 0.42, 2 * (zf - 0.04), [(plenum.x0 + plenum.x1) / 2, y0 + (y1 - y0 - 0.42) / 2, 0]);
    // backing just behind the seams of the solid bays
    const solid = -xe + (l.bays[0]!.x1 - l.bays[0]!.x0);
    for (const s of [-1, 1]) b.box(cavity(), xe - solid - 0.02, y1 - y0 - 0.01, 0.01, [(solid + xe - 0.02) / 2, (y0 + y1) / 2, s * (zf - SKIN - 0.008)]);
    for (const s of [-1, 1]) for (const e of [-1, 1]) b.box(trim(), 0.03, y1 - y0, 0.03, [e * (xe - 0.03), (y0 + y1) / 2, s * (zf - 0.045)]);

    b.push([0, 0, zf]);
    longWall(b, l, l.bays);
    controlDoor(b, ls, l, p);
    // a tag to read from across the yard, where the wall is tall enough to carry one
    const high = l.bays[3];
    if (l.L > 7 && high) {
      const w = Math.min(0.8, high.x1 - high.x0 - 0.14);
      ls.add(b, plateMaterial([p.tag], w, w * 0.32, '#17191b', '#f1f1ec'), w, w * 0.32, [(high.x0 + high.x1) / 2, l.doorTop - 0.12, 0], { d: 0.003, back: '#17191b' });
    }
    cells.forEach((c, i) => breakerCell(b, ls, l.breakers[i]!, c));
    b.pop();
    const mirrored = l.bays.map((x): Bay => ({ ...x, x0: -x.x1, x1: -x.x0, hinge: x.hinge === 1 ? -1 : 1 })).reverse();
    b.push([0, 0, -zf], [0, Math.PI, 0]);
    longWall(b, l, mirrored);
    const back = mirrored.find((x) => x.use === 'door')!;
    ls.add(b, signMaterial('WARNING', ['Engine can start without warning', 'Hearing protection required'], 0.24, 0.12), 0.24, 0.12, [
      (back.x0 + back.x1) / 2,
      l.doorTop - 0.22,
      LEAF,
    ]);
    b.pop();
    b.push([-xe, 0, 0], [0, -Math.PI / 2, 0]);
    endWall(b, l, 'inlet');
    ls.add(b, plateMaterial([p.tag, 'KEEP AIR INLET CLEAR'], 0.3, 0.1, '#17191b', '#f1f1ec', 0.56), 0.3, 0.1, [0, y0 + (y1 - y0) * 0.3, 0]);
    b.pop();
    b.push([xe, 0, 0], [0, Math.PI / 2, 0]);
    endWall(b, l, 'radiator');
    ls.add(b, signMaterial('CAUTION', ['Hot surfaces and moving fan', 'behind this panel'], 0.24, 0.12), 0.24, 0.12, [0, y0 + (y1 - y0) * 0.4, 0.006]);
    b.pop();

    roof(b, l);
    stacks(b, l);
    base(b, l);
    fuelStation(b, ls, l);
    // fuel notice on the plate of the tank, beside the fill box
    const { x: nx, y: ny, w: nw, h: nh } = l.notice;
    ls.add(b, signMaterial('NOTICE', ['Diesel fuel: combustible', 'No smoking or open flame'], nw, nh), nw, nh, [nx, ny, zf - 0.0065]);
    padlock(b, [l.bays[1]!.x1 - 0.085, y0 + 0.02 + (l.doorTop - y0 - 0.02) * 0.47 - 0.05, zf + LEAF + 0.016], 0.8, brushedSteel());

    // years of splash and rain
    const wall = xe - solid - 0.01;
    const wx = (solid + xe) / 2;
    const gh = Math.min(0.34, (y1 - y0) * 0.25);
    for (const s of [-1, 1]) {
      const rot: V3 | undefined = s < 0 ? [0, Math.PI, 0] : undefined;
      b.plane(grime('rise', 1), wall, gh, [wx, y0 + gh / 2, s * (zf + LEAF + 0.0012)], rot);
      b.plane(grime('run', 2), wall, gh * 1.8, [wx, y1 - 0.03 - gh * 0.9, s * (zf + 0.0012)], rot);
    }
  });
}

// ---------------------------------------------------------------- live parts

function Controller({ id, l, p }: { id: string; l: GenLayout; p: Printed }) {
  // one string, so the screen draws again only when a printed digit changes
  const k = useSession((s) => {
    const g = s.plant.state.generators[id];
    if (!engineKnown(s.views[id])) return 'unknown';
    return g ? JSON.stringify(readController(g, s.views[id], p.volts, s.plant.fuelKnown(id))) : '';
  });
  const m = module(l.ctrl);
  const at: V3 = [l.ctrl.x, l.ctrl.y + m.sy, l.zf + LEAF + 0.0232];
  return (
    <>
      <Screen
        w={m.sw}
        h={m.sh}
        position={at}
        k={`${k}|${p.tag}`}
        pxPerM={2600}
        draw={(g, W, H) => (k === 'unknown' ? drawNotKnown(g, W, H, p.tag) : k && drawController(g, W, H, p.tag, JSON.parse(k) as Reading))}
      />
      <mesh material={cover()} geometry={unitPlane} position={[l.ctrl.x, l.ctrl.y, l.zf + LEAF + 0.034]} scale={[l.ctrl.w - 0.034, l.ctrl.h - 0.034, 1]} renderOrder={2} />
    </>
  );
}
const unitPlane = new THREE.PlaneGeometry(1, 1);

function FuelNeedle({ id, l, known }: { id: string; l: GenLayout; known: boolean }) {
  const pct = useSession((s) => Math.round(s.plant.state.generators[id]?.fuelPct ?? 0));
  const r = gaugeR(l.fuel);
  const at: V3 = [l.fuel.x + l.fuel.w * 0.26, l.fuel.y + 0.012, l.zf - 0.01 + 0.0235];
  // any place of the needle is a reading, so a level that nobody knows has none
  if (!known) return <mesh material={positionFlag('open', false)} geometry={unitPlane} position={at} scale={[r * 1.8, r * 0.66, 1]} />;
  return <Needle pct={pct} r={r} at={at} />;
}
/** It mounts when the level gets known, and then stands at that level at once. */
function Needle({ pct, r, at }: { pct: number; r: number; at: V3 }) {
  const ref = useRef<THREE.Group>(null);
  useDamped(needleAngle(pct), 1, (a) => ref.current?.rotation.set(0, 0, a));
  return (
    <group ref={ref} position={at}>
      <mesh material={buttonRed()} geometry={box} position={[0, r * 0.32, 0]} scale={[r * 0.07, r * 0.95, 0.001]} />
    </group>
  );
}
const box = new THREE.BoxGeometry(1, 1, 1);

/**
 * Each cap is a counterweighted flap: gas pressure holds it open, its weight shuts it. The pipes stand
 * side by side, so one hinge line turns them all. `open` null: nobody knows whether the engine runs, and
 * the caps stand halfway in the gray of everything that nobody knows.
 */
function RainCaps({ l, open }: { l: GenLayout; open: boolean | null }) {
  const s = l.stacks[0]!;
  const ref = useRef<THREE.Group>(null);
  useDamped(open === null ? -0.45 : open ? -0.95 : 0, 0.7, (a) => ref.current?.rotation.set(0, 0, a));
  const flap = open === null ? unknownLens() : brushedSteel();
  const parts = built(`gen-caps|${s.r}|${l.stacks.map((c) => c.z).join()}|${open === null}`, (b) => {
    for (const { z } of l.stacks) {
      b.cyl(flap, s.r * 1.08, s.r * 1.08, 0.004, 28, [-s.r - 0.012, 0, z], undefined);
      b.box(brushedSteel(), 0.05, 0.01, 0.03, [0.012, 0.001, z]);
      b.cyl(brushedSteel(), 0.004, 0.004, 0.044, 10, [0, 0, z], [Math.PI / 2, 0, 0]);
    }
  });
  return (
    <group ref={ref} position={[s.x + s.r + 0.012, pipeTop(l) + 0.006, 0]}>
      <Parts parts={parts} />
    </group>
  );
}

const puffTexture = () =>
  once('gen-puff', () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(120,120,118,0.55)');
    r.addColorStop(1, 'rgba(120,120,118,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    return new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.16, size: 0.5, sizeAttenuation: true });
  });
const PUFFS = 14;
/** A thin haze over the outlet. A warm diesel under load shows little more than this. */
function Haze({ l }: { l: GenLayout }) {
  const geo = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(PUFFS * 3), 3)), []);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += Math.min(dt, 0.1);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < PUFFS; i++) {
      const s = l.stacks[i % l.stacks.length]!;
      const u = (t.current * 0.55 + i / PUFFS) % 1;
      const drift = Math.sin(i * 12.9 + t.current * 0.8) * 0.12 * u;
      p.setXYZ(i, s.x - s.r * 0.4 - u * 0.35 + drift, l.H + 0.05 + u * 1.3, s.z + Math.cos(i * 7.7) * 0.14 * u);
    }
    p.needsUpdate = true;
  });
  return <points geometry={geo} material={puffTexture()} frustumCulled={false} raycast={() => null} />;
}

const plainGrip = () => textMaterial('', 0.02, 0.012, '#3a3f43', '#ffffff');
/** The mark on the end of the toggle. A tripped one shows neither on nor off. */
const GRIP: Record<SwitchPos, () => THREE.Material> = {
  closed: () => textMaterial('I', 0.02, 0.012, '#c62828', '#ffffff'),
  open: () => textMaterial('O', 0.02, 0.012, '#2f8f5b', '#ffffff'),
  tripped: plainGrip,
  'racked-out': plainGrip,
};
function OutputBreaker({ id, c, zf }: { id: string; c: Spot; zf: number }) {
  const view = useNode(id);
  const position = view?.position ?? 'open';
  const known = view?.positionKnown ?? false;
  const ref = useRef<THREE.Group>(null);
  // a tripped toggle rests in the middle, between on and off, and so does one whose position nobody knows
  useDamped(known ? { closed: -0.5, tripped: 0, open: 0.5, 'racked-out': 0.5 }[position] : 0, 0.25, (a) => ref.current?.rotation.set(a, 0, 0));
  const z = zf + LEAF;
  const x = c.x - c.w * 0.04;
  return (
    <Pick id={id}>
      <group ref={ref} position={[x, c.y - c.h * 0.16, z + 0.03]}>
        <mesh material={blackPlastic()} geometry={box} position={[0, 0, 0.018]} scale={[c.w * 0.11, c.h * 0.045, 0.032]} castShadow />
        <mesh material={known ? GRIP[position]() : plainGrip()} geometry={unitPlane} position={[0, 0, 0.0345]} scale={[c.w * 0.1, c.h * 0.04, 1]} />
      </group>
      <mesh material={positionFlag(position, known)} geometry={unitPlane} position={[x, c.y + c.h * 0.035, z + 0.0345]} scale={[c.w * 0.4, c.h * 0.07, 1]} />
      <HitBox id={id} size={[c.w, c.h, 0.06]} position={[c.x, c.y, z + 0.03]} />
    </Pick>
  );
}

export function Generator({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as unknown as GeneratorProps;
  const l = useMemo(() => genLayout(enclosureFor(p.sizeKw), p.breakers.length), [p.sizeKw, p.breakers.length]);
  const known = engineKnown(useNode(id));
  const fuelKnown = useSession((s) => s.plant.fuelKnown(id));
  const running = useSession((s) => (GEN_RUNNING as readonly string[]).includes(s.plant.state.generators[id]?.state ?? ''));
  const ratings = useSession((s) =>
    JSON.stringify(
      p.breakers
        .map((b) => s.model.nodes.get(b)!)
        .map((n) => [n.tag, [n.node.rating?.a && `${n.node.rating.a} A`, n.node.rating?.poles && `${n.node.rating.poles}P`].filter(Boolean).join('  ')].filter(Boolean)),
    ),
  );
  const text: Printed = {
    ...p,
    tag: unit.tag,
    line1: ratingOf(p),
    line2: p.feeds ? `SUPPLIES ${p.feeds}` : 'STANDBY DIESEL GENERATOR',
  };
  const cells = p.breakers.length ? (JSON.parse(ratings) as string[][]) : [null];
  const parts = shell(`generator|${JSON.stringify([l.L, l.H, text.tag, text.line1, text.line2])}|${ratings}`, l, text, cells);
  return (
    <Pick id={id}>
      <Parts parts={parts} />
      <Controller id={id} l={l} p={text} />
      <FuelNeedle id={id} l={l} known={known && fuelKnown} />
      <RainCaps l={l} open={known ? running : null} />
      {known && running && <Haze l={l} />}
      {p.breakers.map((b, i) => (
        <OutputBreaker key={b} id={b} c={l.breakers[i]!} zf={l.zf} />
      ))}
    </Pick>
  );
}
