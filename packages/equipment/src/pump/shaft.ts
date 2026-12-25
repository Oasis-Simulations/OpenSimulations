/** End suction pump, or a bare motor on its base, with coupling, guard and piping. */
import * as THREE from 'three';
import { blackPlastic, brass, brushedSteel, darkSteel, once, rackDoorPerfTexture, rubber, type Batch, type V3 } from '@openline3d/scene-kit';
import { conduit } from '../shared/steelwork';
import { along, boltCircle, disconnectStand, flange, flangePair, foam, gaugeBody, grout, jacket, lathe, pipe, studs, tefcMotor, tube } from '../shared/piping';
import type { LabelSheet } from '../shared/sheet';
import { PIPE } from './sizes';
import { paint } from '../ups/hardware';
import { platePlace, plateScale } from './plate';
import { GEARED } from './reach';
import { valveNeck, type ShaftLayout, type Stand } from './spec';
import { valve } from './valve';

/** Enamel on castings. */
export const enamel = (color: string) => paint(color, 0.46, 0.12, 0.7);

const IN = 0.0254;
export const motorPaint = () => enamel('#7d888d');
const pumpPaint = () => enamel('#2f5f8c');
const basePaint = () => paint('#4b5257', 0.55, 0.16, 0.7);
const boxPaint = () => paint('#b4b8b6', 0.5, 0.16, 0.6);

/** Guard steel: open enough to see the coupling turn. */
export const guardMesh = () =>
  once('guard-mesh', () => {
    // blended, not cut: far away the holes average out and the turning parts still show
    const alphaMap = rackDoorPerfTexture(10, 0.66);
    return new THREE.MeshStandardMaterial({
      color: '#d9a514',
      roughness: 0.5,
      metalness: 0.15,
      envMapIntensity: 0.8,
      alphaMap,
      transparent: true,
      depthWrite: true,
      forceSinglePass: true,
      side: THREE.DoubleSide,
    });
  });
const guardSolid = () => enamel('#d9a514');
/** A strip bent through `profile`, `len` long along +x, with holes of true size. */
export function meshStrip(b: Batch, profile: readonly [number, number][], len: number, pos: V3, rot?: V3, tile = 0.1) {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let s = 0;
  profile.forEach(([y, z], i) => {
    const a = profile[Math.max(0, i - 1)]!;
    const c = profile[Math.min(profile.length - 1, i + 1)]!;
    const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    if (i) s += Math.hypot(y - profile[i - 1]![0], z - profile[i - 1]![1]);
    for (const e of [0, 1]) {
      p.push(e * len, y, z);
      n.push(0, (c[1] - a[1]) / l, -(c[0] - a[0]) / l);
      uv.push((e * len) / tile, s / tile);
    }
    if (i) {
      const k = (i - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  b.add(g, guardMesh(), pos, rot);
  g.dispose();
}

function base(b: Batch, l: ShaftLayout) {
  const c = basePaint();
  const { x0, x1, w, h } = l.base;
  const mid = (x0 + x1) / 2;
  const len = x1 - x0;
  const z = l.zs;
  b.bevel(grout(), len - 0.03, h - 0.014, w - 0.03, 0.003, [mid, (h - 0.014) / 2, z]);
  for (const s of [-1, 1]) {
    // channel on its back edge, flanges outward
    b.box(c, len, h, 0.008, [mid, h / 2, z + s * (w / 2 - 0.036)], undefined, true);
    for (const y of [0.004, h - 0.004]) b.box(c, len, 0.008, 0.036, [mid, y, z + s * (w / 2 - 0.018)]);
    b.box(c, 0.008, h, w - 0.08, [s < 0 ? x0 + 0.004 : x1 - 0.004, h / 2, z]);
    for (const f of [0.12, 0.5, 0.88]) {
      b.cyl(conduit(), 0.008, 0.008, 0.03, 8, [x0 + len * f, 0.02, z + s * (w / 2 - 0.016)]);
      b.cyl(conduit(), 0.014, 0.014, 0.012, 6, [x0 + len * f, 0.014, z + s * (w / 2 - 0.016)]);
    }
  }
}

/** Coupling guard: an arch of mesh in a painted frame, open at the ends for the shafts. */
function guard(b: Batch, xa: number, xb: number, r: number, l: ShaftLayout) {
  const len = xb - xa;
  const floor = l.base.h - l.ys;
  const arc: [number, number][] = [[floor, r]];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI;
    arc.push([Math.sin(a) * r, Math.cos(a) * r]);
  }
  arc.push([floor, -r]);
  meshStrip(b, arc, len, [xa, l.ys, l.zs]);
  const m = guardSolid();
  for (const x of [xa, xb]) {
    b.torus(m, r, 0.006, [x, l.ys, l.zs], [0, -Math.PI / 2, 0], Math.PI);
    for (const s of [-1, 1]) b.box(m, 0.012, l.ys - l.base.h, 0.012, [x, (l.ys + l.base.h) / 2, l.zs + s * r]);
  }
  for (const s of [-1, 1]) {
    b.box(m, len + 0.03, 0.006, 0.034, [(xa + xb) / 2, l.base.h + 0.003, l.zs + s * (r + 0.012)]);
    for (const x of [xa + 0.02, xb - 0.02]) b.cyl(conduit(), 0.007, 0.007, 0.01, 6, [x, l.base.h + 0.01, l.zs + s * (r + 0.018)]);
  }
}

/** Gauge on a short nipple with a cock; returns where its needle turns. */
function gauge(b: Batch, sheet: LabelSheet, at: V3, up: number): V3 {
  b.cyl(brass(), 0.008, 0.008, up, 10, [at[0], at[1] + up / 2, at[2]]);
  b.bevel(brass(), 0.03, 0.026, 0.026, 0.005, [at[0], at[1] + up * 0.4, at[2]]);
  b.box(blackPlastic(), 0.05, 0.006, 0.012, [at[0] + 0.014, at[1] + up * 0.4 + 0.019, at[2]]);
  const c: V3 = [at[0], at[1] + up + 0.05, at[2]];
  gaugeBody(b, blackPlastic(), c, 0.052);
  sheet.put(b, 'dial', [c[0], c[1], c[2] + 0.0152]);
  return [c[0], c[1], c[2] + 0.0162];
}

/** A riser from `y0` to the top of the unit, where the pipe of the building starts. */
function riser(b: Batch, l: ShaftLayout, x: number, z: number, y0: number, dn: number) {
  const p = PIPE[dn]!;
  const r = (p.od * IN) / 2;
  // the bolts of the top flange end at the height of the unit
  const h = l.size[1] - p.flange * IN * 0.036;
  const m = l.insulated ? foam() : enamel('#8b9296');
  b.cyl(m, r, r, h - y0, 26, [x, (h + y0) / 2, z], undefined, true);
  if (l.insulated && h - 0.1 - (y0 + 0.07) > 0.05) {
    b.cyl(jacket(), r + 0.027, r + 0.027, h - 0.1 - (y0 + 0.07), 28, [x, (h - 0.1 + y0 + 0.07) / 2, z]);
  }
  flange(b, enamel('#8b9296'), [x, h - 0.011, z], 'y', p.flange * IN, 0.022, 8);
  b.circle(rubber(), r * 0.96, 26, [x, h + 0.0006, z], [-Math.PI / 2, 0, 0]);
}

function valveStation(b: Batch, x: number, z: number, y: number, dn: number, check: boolean): number {
  const p = PIPE[dn]!;
  const od = p.flange * IN;
  const cast = enamel('#8b9296');
  const iron = darkSteel();
  const t = 0.02;
  let at = y;
  // rubber connector keeps the vibration of the pump out of the pipe
  const flex = 0.16;
  flange(b, cast, [x, at + t / 2, z], 'y', od, t, 8);
  const r = (p.od * IN) / 2;
  lathe(
    b,
    rubber(),
    [x, at + t, z],
    'y',
    [
      [0, r * 1.02],
      [flex * 0.2, r * 1.06],
      [flex * 0.38, r * 1.34],
      [flex * 0.5, r * 1.44],
      [flex * 0.62, r * 1.34],
      [flex * 0.8, r * 1.06],
      [flex, r * 1.02],
    ],
    28,
  );
  for (const [px, , pz] of boltCircle([x, 0, z], 'y', od * 0.47, 4, 0.4)) b.cyl(conduit(), 0.006, 0.006, flex + 0.09, 8, [px, at + t + flex / 2, pz]);
  at += t + flex;
  flange(b, cast, [x, at + t / 2, z], 'y', od, t, 8);
  at += t + 0.0015;
  if (check) {
    const cl = Math.max(0.1, r * 1.5);
    lathe(
      b,
      iron,
      [x, at, z],
      'y',
      [
        [0, od * 0.4],
        [cl * 0.2, od * 0.42],
        [cl * 0.8, od * 0.42],
        [cl, od * 0.4],
      ],
      28,
    );
    studs(b, conduit(), [x, at + cl / 2, z], 'y', od * 0.455, 8, 0.006, cl + 0.07);
    at += cl + 0.0015;
    flange(b, cast, [x, at + t / 2, z], 'y', od, t, 0);
    at += t + 0.0015;
  }
  const v = p.valve * IN;
  valve(b, enamel('#3a3f43'), [x, at + v / 2, z], od * 0.94, v, valveNeck(dn), dn >= GEARED);
  at += v;
  flange(b, cast, [x, at + t / 2, z], 'y', od, t, 8);
  return at + t;
}

/** The motor's plate, flat on the fins above the terminal box. */
export function dataPlate(b: Batch, sheet: LabelSheet, f: ShaftLayout['frame'], m: ReturnType<typeof tefcMotor>) {
  const x = m.boxFace[0];
  // the cover of the box is 5 % larger than the box
  const { angle: a, r: R } = platePlace(f, m.boxFace[1] + m.boxSize[1] * 0.525);
  const scale = plateScale(f);
  b.box(brushedSteel(), 0.126 * scale, 0.076 * scale, 0.002, [x, Math.sin(a) * (R - 0.0015), Math.cos(a) * (R - 0.0015)], [-a, 0, 0]);
  sheet.put(b, 'motor', [x, Math.sin(a) * R, Math.cos(a) * R], [-a, 0, 0]);
}

/** The disconnect on its stand with its two labels, and the conduit from it up to the supply at `top`. */
export function supplyStand(b: Batch, sheet: LabelSheet, { x, z, box }: Stand, top: number) {
  b.push([x, 0, z]);
  const s = disconnectStand(b, box, top, boxPaint(), false);
  sheet.put(b, 'plate', [s.x, s.cy + box.h * 0.2, s.front + 0.0014]);
  sheet.put(b, 'volt', [s.x, s.cy - box.h * 0.18, s.front + 0.0014]);
  /** radius of the conduit */
  const cr = box.a >= 400 ? 0.04 : box.a >= 200 ? 0.03 : 0.018;
  b.cyl(conduit(), cr, cr, top - s.top, 18, [s.x, (top + s.top) / 2, s.z]);
  for (const y of [s.top + 0.011, s.bottom - 0.011]) b.cyl(conduit(), cr * 1.35, cr * 1.35, 0.022, 8, [s.x, y, s.z]);
  b.pop();
  return { s, cr };
}

export interface Needles {
  discharge: V3;
  suction: V3;
}
export interface ShaftMarks {
  /** middle and radius of the coupling */
  hub: { x: number; r: number; len: number };
  fan: { x: number; r: number };
}

export function shaftMarks(l: ShaftLayout): ShaftMarks {
  const f = l.frame;
  const N = f.N * IN;
  const L = (f.C - f.N) * IN;
  const cowl = L * 0.17;
  const y1 = l.xm - N - L + cowl;
  return {
    hub: { x: (l.xm + l.xp) / 2, r: Math.max(0.055, f.U * IN * 1.35), len: Math.min(N * 1.7, 0.24) },
    fan: { x: y1 - cowl * 0.62, r: ((f.P * IN) / 2) * 0.72 },
  };
}

export function buildShaft(b: Batch, l: ShaftLayout, sheet: LabelSheet): Needles | null {
  const { frame: f, ys, zs, xm, xp, base: bs } = l;
  base(b, l);
  const paint = motorPaint();
  const plateSteel = basePaint();

  b.push([xm, ys, zs]);
  const m = tefcMotor(b, paint, f);
  // riser blocks bring the motor to the height of the pump
  const under = ys - f.D * IN - bs.h;
  const y = -f.D * IN - under / 2;
  if (under > 0.05)
    for (const s of [-1, 1]) {
      b.box(plateSteel, m.footLength + 0.05, under - 0.02, 0.012, [m.footX, y, s * f.E * IN * 1.18]);
      b.box(plateSteel, m.footLength + 0.05, under - 0.02, 0.012, [m.footX, y, s * f.E * IN * 0.76]);
      b.box(plateSteel, m.footLength + 0.05, 0.012, m.footDepth * 0.34, [m.footX, -f.D * IN - 0.006, s * f.E * IN]);
      b.box(plateSteel, m.footLength + 0.05, 0.009, m.footDepth * 0.34, [m.footX, -f.D * IN - under + 0.0045, s * f.E * IN]);
    }
  else b.box(plateSteel, m.footLength + 0.04, under, m.footDepth, [m.footX, y, 0]);
  dataPlate(b, sheet, l.frame, m);
  const box = m.box;
  b.pop();

  // disconnect, supply conduit up, motor whip across
  const { stand } = l;
  const { s, cr } = supplyStand(b, sheet, stand, l.size[1]);
  const bx = xm + box[0];
  const by = ys + box[1];
  const bz = zs + box[2];
  const sz = stand.z + s.z;
  const low = Math.max(bs.h + cr + 0.02, by - Math.max(0.12, cr * 5));
  pipe(
    b,
    blackPlastic(),
    [
      [stand.x + s.x, s.bottom - 0.02, sz],
      [stand.x + s.x, low, sz],
      [(stand.x + s.x + bx) / 2, low, bz],
      [bx, low, bz],
      [bx, by - 0.02, bz],
    ],
    cr,
    cr * 3.2,
    14,
    6,
  );
  b.cyl(conduit(), cr * 1.3, cr * 1.3, 0.024, 8, [bx, by - 0.012, bz]);

  const marks = shaftMarks(l);
  const gr = Math.max(marks.hub.r + 0.035, f.D * IN * 0.62);

  if (l.machine === 'motor') {
    // the driven machine is not in the drawing: a pillow block carries the shaft end
    const px = xp + marks.hub.len / 2 + 0.11;
    b.cyl(brushedSteel(), (f.U * IN) / 2, (f.U * IN) / 2, px + 0.13 - xp, 18, [(px + 0.13 + xp) / 2, ys, zs], along('x'));
    guard(b, xm - f.N * IN + 0.012, xp + marks.hub.len / 2 + 0.03, gr, l);
    const bh = ys - bs.h;
    const ped = bh - 0.07;
    b.box(plateSteel, 0.12, ped, 0.26, [px, bs.h + ped / 2, zs]);
    b.bevel(paint, 0.075, 0.03, 0.24, 0.006, [px, ys - 0.055, zs]);
    b.cyl(paint, 0.062, 0.062, 0.07, 26, [px, ys, zs], along('x'));
    b.box(paint, 0.07, 0.05, 0.1, [px, ys - 0.03, zs]);
    for (const e of [-1, 1]) b.cyl(conduit(), 0.01, 0.01, 0.018, 6, [px, ys - 0.034, zs + e * 0.095]);
    b.box(blackPlastic(), 0.004, 0.02, 0.006, [px + 0.131 + 0.0, ys, zs]);
    return null;
  }

  // ---------------------------------------------------------------- pump
  const r = l.row;
  const c = pumpPaint();
  const xs = xp + r.CP * IN;
  const xv = xs - r.Y * IN;
  const Z = r.Z * IN;
  const rd = (r.dis * IN) / 2 + 0.008;
  const rs = (r.suc * IN) / 2 + 0.008;
  const top = ys + r.X * IN;
  guard(b, xm - f.N * IN + 0.012, xp + marks.hub.len / 2 + 0.05, gr, l);

  // volute: a passage that grows round the casing and leaves straight up at the rear
  const path: THREE.Vector3[] = [];
  const rad: number[] = [];
  const turns = 30;
  for (let i = 0; i <= turns; i++) {
    const t = i / turns;
    const a = ((22 + t * 338) * Math.PI) / 180;
    const pr = rd * (0.5 + 0.52 * t);
    const R = Z - rd * 0.52 * (1 - t);
    path.push(new THREE.Vector3(xv, ys + Math.sin(a) * R, zs - Math.cos(a) * R));
    rad.push(pr);
  }
  path.push(new THREE.Vector3(xv, ys + Math.max(Z * 0.4, 0.02), zs - Z), new THREE.Vector3(xv, top - 0.01, zs - Z));
  rad.push(rd * 1.02, rd);
  const scroll = tube(path, (i) => rad[i]!, 20);
  b.add(scroll, c, undefined, undefined, undefined, true);
  scroll.dispose();
  // casing walls, back cover with its bolts, suction nozzle
  const half = rd * 0.86;
  b.cyl(c, Z, Z, half * 2, 40, [xv, ys, zs], along('x'));
  b.cyl(c, Z * 0.93, Z * 0.93, 0.02, 40, [xv - half - 0.01, ys, zs], along('x'));
  studs(b, conduit(), [xv - half - 0.02, ys, zs], 'x', Z * 0.85, 12, 0.0075, 0.024);
  const ft = 0.021;
  lathe(
    b,
    c,
    [xv, ys, zs],
    'x',
    [
      [half - 0.004, Z * 0.99],
      [half + 0.01, Z * 0.9],
      [half + (xs - xv - half) * 0.45, rs * 1.25],
      [xs - xv - ft, rs * 1.12],
    ],
    34,
  );
  // bearing frame back to the coupling
  const rf = Math.max(0.05, r.D * IN * 0.28);
  const xb = xv - half - 0.02;
  const bearing = xp + 0.075;
  lathe(
    b,
    c,
    [xp, ys, zs],
    'x',
    [
      [bearing - xp, 0],
      [bearing - xp, rf * 0.62],
      [bearing - xp + 0.012, rf * 0.96],
      [bearing - xp + 0.03, rf],
      [(xb - xp) * 0.62, rf],
      [(xb - xp) * 0.72, rf * 1.16],
      [xb - xp - 0.03, Math.min(Z * 0.74, rf * 1.9)],
      [xb - xp - 0.016, Math.min(Z * 0.8, rf * 2)],
      [xb - xp, Math.min(Z * 0.8, rf * 2)],
    ],
    32,
  );
  studs(b, conduit(), [bearing + 0.012, ys, zs], 'x', rf * 0.8, 6, 0.006, 0.02);
  b.cyl(brushedSteel(), Math.max(0.011, f.U * IN * 0.4), Math.max(0.011, f.U * IN * 0.4), bearing - xp + 0.03, 16, [(bearing + xp) / 2 + 0.01, ys, zs], along('x'));
  // oil cup and bearing foot, clear of the guard
  const clear = xp + marks.hub.len / 2 + 0.05;
  const ox = Math.max(clear + 0.03, xp + (xb - xp) * 0.45);
  b.cyl(brass(), 0.007, 0.007, 0.03, 8, [ox, ys + rf + 0.012, zs]);
  b.cyl(brushedSteel(), 0.017, 0.013, 0.034, 14, [ox, ys + rf + 0.042, zs]);
  const fx = ox;
  b.box(c, 0.012, ys - bs.h - rf * 0.8, 0.085, [fx, (ys - rf * 0.8 + bs.h) / 2, zs]);
  b.box(c, 0.07, 0.01, 0.1, [fx + 0.02, bs.h + 0.005, zs]);
  b.cyl(conduit(), 0.008, 0.008, 0.014, 6, [fx + 0.035, bs.h + 0.016, zs]);
  // casing feet
  const A = r.A * IN;
  const fh = 0.02;
  b.box(c, half * 2.1, fh, A, [xv, bs.h + fh / 2, zs]);
  for (const e of [-1, 1]) {
    b.box(c, half * 1.9, r.D * IN * 0.62, 0.016, [xv, bs.h + r.D * IN * 0.31, zs + e * Math.min(A * 0.32, Z * 0.72)]);
    b.box(c, 0.014, r.D * IN * 0.34, A * 0.36, [xv, bs.h + r.D * IN * 0.17, zs + e * A * 0.26]);
    b.cyl(conduit(), 0.011, 0.011, 0.018, 6, [xv, bs.h + fh + 0.009, zs + e * (A / 2 - 0.028)]);
  }
  // drain plug and the direction of rotation
  b.cyl(brass(), 0.011, 0.011, 0.02, 6, [xv, ys - Math.min(r.D * IN * 0.5, Z * 0.6), zs + Z * 0.86 + 0.012], along('z'));
  sheet.put(b, 'turn', [xv, ys, zs + Z + rd * 0.468 + 0.003]);

  // discharge
  const dis = PIPE[r.dis]!;
  const zd = zs - Z;
  flangePair(b, c, [xv, top, zd], 'y', dis.flange * IN, 0.02, 8);
  const yd = valveStation(b, xv, zd, top + 0.0225, r.dis, true);
  const g1 = gauge(b, sheet, [xv + rd + 0.0, yd + 0.075, zd + rd * 0.6 + 0.02], 0.07);
  b.cyl(brass(), 0.008, 0.008, 0.05, 10, [xv + rd, yd + 0.075, zd + rd * 0.6], along('z'));
  riser(b, l, xv, zd, yd, r.dis);

  // suction diffuser: outlet to the pump, inlet up, strainer cover at the far end, foot to the floor
  const sd = r.sd;
  const cast = enamel('#3a3f43');
  flangePair(b, c, [xs, ys, zs], 'x', PIPE[r.suc]!.flange * IN, 0.02, 8);
  const x1 = xs + 0.02;
  const rb = sd.b * IN * 0.94;
  const rin = (r.riser * IN) / 2 + 0.008;
  lathe(
    b,
    cast,
    [x1, ys, zs],
    'x',
    [
      [0, rs * 1.1],
      [sd.c * IN * 0.35, rs * 1.15],
      [sd.c * IN * 0.52, rb],
      [sd.d * IN - 0.075, rb],
    ],
    34,
  );
  const xc = x1 + sd.d * IN - 0.05;
  for (const e of [-1, 1]) b.cyl(cast, rb * 1.13, rb * 1.13, 0.018, 34, [xc - 0.012 + e * 0.0098, ys, zs], along('x'));
  studs(b, conduit(), [xc - 0.012, ys, zs], 'x', rb * 1.03, 10, 0.0085, 0.066);
  lathe(
    b,
    cast,
    [xc, ys, zs],
    'x',
    [
      [0, rb * 0.78],
      [0.018, rb * 0.7],
      [0.028, rb * 0.4],
      [0.03, 0],
    ],
    30,
  );
  const xi = x1 + sd.c * IN;
  const inlet = ys + sd.a * IN;
  b.cyl(cast, rin * 1.06, rin * 1.12, inlet - ys, 28, [xi, (inlet + ys) / 2, zs], undefined, true);
  const xf = x1 + sd.e * IN;
  b.cyl(conduit(), 0.03, 0.03, ys - sd.b * IN * 0.9, 18, [xf, (ys - sd.b * IN * 0.9) / 2, zs]);
  b.cyl(conduit(), 0.075, 0.075, 0.01, 20, [xf, 0.005, zs]);
  b.cyl(cast, 0.044, 0.044, 0.05, 18, [xf, ys - sd.b * IN * 0.95, zs]);
  // blow-down cock under the strainer
  b.cyl(brass(), 0.01, 0.01, 0.06, 10, [xi, ys - rb - 0.02, zs + 0.02]);
  b.box(blackPlastic(), 0.012, 0.007, 0.05, [xi, ys - rb - 0.03, zs + 0.045]);
  flangePair(b, cast, [xi, inlet, zs], 'y', PIPE[r.riser]!.flange * IN, 0.02, 8);
  const yi = valveStation(b, xi, zs, inlet + 0.0225, r.riser, false);
  b.cyl(brass(), 0.008, 0.008, 0.05, 10, [xs + sd.c * IN * 0.55, ys + rb + 0.01, zs + 0.01]);
  const g2 = gauge(b, sheet, [xs + sd.c * IN * 0.55, ys + rb + 0.02, zs + 0.01], 0.05);
  riser(b, l, xi, zs, yi, r.riser);
  return { discharge: g1, suction: g2 };
}
