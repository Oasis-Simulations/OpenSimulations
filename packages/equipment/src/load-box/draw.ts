/** The still parts of the boxes for lighting, elevators and plain connections. Frame: floor level, front +z. */
import * as THREE from 'three';
import { bezelMaterial, blackPlastic, brass, brushedSteel, darkSteel, once, rubber, signMaterial, textMaterial, type Batch, type V3 } from '@openline3d/scene-kit';
import type { LabelSheet } from '../shared/labelSheet';
import { cavity, conduit } from '../shared/steelwork';
import { paint } from '../ups/hardware';
import { grey, greyDark, nameplate, stubs, type LoadText } from './common';
import { outline, type LoadSize } from './sizes';

// ---------------------------------------------------------------- lighting relay panel

const clear = () =>
  once(
    'relay-window',
    () => new THREE.MeshStandardMaterial({ color: '#dfe8ea', transparent: true, opacity: 0.13, roughness: 0.06, metalness: 0, envMapIntensity: 1.2, depthWrite: false }),
  );

export function relayFace(s: LoadSize) {
  const rows = s.count / 2;
  const head = Math.min(0.17, s.H * 0.3);
  const foot = Math.min(0.12, s.H * 0.22);
  const y1 = s.y0 + s.H - head;
  const y0 = s.y0 + foot;
  const w = s.W - 0.09;
  return { rows, head, foot, y0, y1, w, pitch: (y1 - y0 - 0.02) / rows, lcdY: s.y0 + foot * 0.56, zf: s.D / 2 - 0.006 };
}
/** Centre of relay `i`, left column first. */
export function relayAt(s: LoadSize, i: number): V3 {
  const f = relayFace(s);
  const col = i < f.rows ? -1 : 1;
  return [col * f.w * 0.25, f.y1 - 0.01 - f.pitch * ((i % f.rows) + 0.5), 0.012];
}

export function drawRelay(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  const { W, H, D, y0 } = s;
  const f = relayFace(s);
  const mid = y0 + H / 2;
  const deep = D - 0.014;
  // an open tub, so that the relays show through the window
  b.box(grey(), W, H, 0.003, [0, mid, -D / 2 + 0.0015], undefined, true);
  for (const e of [-1, 1]) {
    b.box(grey(), 0.003, H, deep, [e * (W / 2 - 0.0015), mid, -0.007], undefined, true);
    b.box(grey(), W - 0.006, 0.003, deep, [0, mid + e * (H / 2 - 0.0015), -0.007], undefined, true);
  }
  // door with its window cut out
  const z = f.zf - 0.001;
  const winW = f.w;
  b.bevel(grey(), W, f.head - 0.002, 0.012, 0.003, [0, y0 + H - f.head / 2 + 0.001, z], undefined, true);
  b.bevel(grey(), W, f.foot - 0.002, 0.012, 0.003, [0, y0 + f.foot / 2 - 0.001, z], undefined, true);
  const side = (W - winW) / 2;
  for (const e of [-1, 1]) b.bevel(grey(), side, f.y1 - f.y0 + 0.006, 0.0118, 0.003, [e * (W / 2 - side / 2), (f.y0 + f.y1) / 2, z], undefined, true);
  b.plane(clear(), winW, f.y1 - f.y0, [0, (f.y0 + f.y1) / 2, z + 0.001]);
  for (const e of [-1, 1]) {
    b.box(darkSteel(), winW + 0.004, 0.004, 0.004, [0, e > 0 ? f.y1 : f.y0, z + 0.005]);
    b.box(darkSteel(), 0.004, f.y1 - f.y0, 0.004, [e * (winW / 2), (f.y0 + f.y1) / 2, z + 0.005]);
  }
  // relay modules on a backplane, wired to terminals at the outer edge
  b.box(paint('#d9dcd8', 0.6, 0.1, 0.5), winW + 0.05, f.y1 - f.y0 + 0.06, 0.004, [0, (f.y0 + f.y1) / 2, -D / 2 + 0.02]);
  for (let i = 0; i < s.count; i++) {
    const [x, y, zc] = relayAt(s, i);
    const e = Math.sign(x);
    const cw = winW * 0.3;
    const ch = f.pitch * 0.8;
    b.bevel(blackPlastic(), cw, ch, 0.04, 0.003, [x, y, zc - 0.022]);
    ls.box(b, '#e9e7df', cw * 0.36, ch * 0.5, 0.001, [x - e * cw * 0.2, y, zc - 0.0015]);
    ls.add(b, textMaterial(String(i + 1), 0.02, 0.012, '#e9e7df', '#15181b'), ch * 0.7, ch * 0.42, [x - e * cw * 0.2, y, zc - 0.0009], { d: 0 });
    b.box(paint('#4f7f5f', 0.6, 0.1, 0.4), winW * 0.06, ch * 0.7, 0.02, [x + e * winW * 0.2, y, zc - 0.034]);
  }
  // hinges, latch, display frame
  for (const k of [0.2, 0.8]) b.cyl(greyDark(), 0.005, 0.005, Math.min(0.08, H * 0.16), 12, [-W / 2 + 0.001, y0 + H * k, D / 2 - 0.008]);
  b.disc(brushedSteel(), 0.011, 0.005, 20, [W / 2 - 0.024, f.lcdY, D / 2 + 0.0005]);
  b.box(darkSteel(), 0.002, 0.011, 0.001, [W / 2 - 0.024, f.lcdY, D / 2 + 0.0034]);
  b.bevel(bezelMaterial(), 0.12, 0.04, 0.006, 0.002, [-0.03, f.lcdY, D / 2 - 0.001]);
  for (const i of [0, 1, 2]) ls.disc(b, '#3a3f43', 0.0055, 0.003, 14, [0.055 + i * 0.015, f.lcdY, D / 2]);
  nameplate(b, ls, t, Math.min(0.3, (f.head - 0.035) / 0.44, W - 0.06), [0, y0 + H - f.head / 2, D / 2 - 0.001]);
  stubs(b, s, 0.03);
}

// ---------------------------------------------------------------- hydraulic elevator pump unit

/** Heights read from the front view in the guide: oil tank on side plates, open space for the valves, controller box. */
export const ELEV = { foot: 0.13, tank: 0.68, box: 0.973, boxD: 0.22 };

export function drawElevator(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  const { W, H, D } = s;
  const e = ELEV;
  const zf = D / 2 - 0.004;
  const lip = 0.036;
  const bw = W - 2 * lip;
  const oil = paint('#4b5358', 0.5, 0.14, 0.7);
  // side plates down to the floor, with a turned foot and its bolts
  for (const x of [-1, 1]) {
    b.box(oil, 0.005, e.tank, D, [x * (bw / 2 - 0.0025), e.tank / 2, 0], undefined, true);
    b.box(oil, lip, 0.005, D, [x * (bw / 2 + lip / 2), 0.0025, 0]);
    for (const z of [-1, 1]) b.cyl(brushedSteel(), 0.009, 0.009, 0.007, 6, [x * (bw / 2 + lip * 0.55), 0.0085, z * (D / 2 - 0.05)]);
  }
  b.box(oil, bw - 0.012, e.tank - e.foot - 0.004, D - 0.024, [0, (e.tank + e.foot) / 2 - 0.002, 0], undefined, true);
  b.box(oil, bw - 0.012, 0.014, 0.004, [0, 0.27, D / 2 - 0.011]);
  b.bevel(oil, bw, 0.008, D, 0.002, [0, e.tank, 0], undefined, true);
  // drain
  b.cyl(brass(), 0.013, 0.013, 0.035, 14, [bw * 0.3, e.foot - 0.014, D * 0.25]);
  b.cyl(brass(), 0.018, 0.018, 0.012, 6, [bw * 0.3, e.foot - 0.034, D * 0.25]);

  // on the tank: filler cap, the pipe of the motor leads, valve block with its coils, shut-off valve to the jack
  const y = e.tank + 0.004;
  b.cyl(blackPlastic(), 0.042, 0.046, 0.06, 26, [-bw * 0.36, y + 0.03, D * 0.2]);
  b.cyl(conduit(), 0.014, 0.014, e.box - y, 16, [-bw * 0.2, (y + e.box) / 2, D * 0.12]);
  const [vx, vz] = [bw * 0.27, D * 0.22];
  b.bevel(brushedSteel(), 0.15, 0.1, 0.11, 0.004, [vx, y + 0.05, vz], undefined, true);
  for (const [k, x] of [-0.045, 0, 0.045].entries()) {
    b.cyl(blackPlastic(), 0.021, 0.021, 0.05, 18, [vx + x, y + 0.125 + (k === 1 ? 0.012 : 0), vz - 0.02]);
    b.cyl(brushedSteel(), 0.007, 0.007, 0.012, 6, [vx + x, y + 0.156 + (k === 1 ? 0.012 : 0), vz - 0.02]);
    b.cyl(brass(), 0.014, 0.014, 0.02, 6, [vx + x, y + 0.035, vz + 0.063], [Math.PI / 2, 0, 0]);
  }
  b.cyl(brushedSteel(), 0.02, 0.02, 0.13, 18, [vx - 0.14, y + 0.055, vz], [0, 0, Math.PI / 2]);
  b.bevel(brass(), 0.06, 0.055, 0.05, 0.006, [vx - 0.135, y + 0.055, vz]);
  b.cyl(brass(), 0.008, 0.008, 0.03, 10, [vx - 0.135, y + 0.095, vz]);
  b.box(blackPlastic(), 0.15, 0.007, 0.02, [vx - 0.2, y + 0.11, vz], [0, 0, -0.12]);

  // plates with round holes that carry the box from the back of the tank
  const zb = zf - e.boxD;
  const shape = new THREE.Shape();
  shape
    .moveTo(-D / 2 + 0.01, e.tank)
    .lineTo(zb + 0.006, e.tank)
    .lineTo(zb + 0.006, H - 0.12)
    .closePath();
  const deep = zb + D / 2;
  for (let i = 0; i < 5; i++) {
    const f = 0.1 + i * 0.155;
    const hole = new THREE.Path();
    hole.absarc(zb - deep * (1 - f) * 0.42, e.tank + (H - 0.12 - e.tank) * f, 0.055 * (1 - f) ** 0.8, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.005, bevelEnabled: false, curveSegments: 10 }).rotateY(-Math.PI / 2);
  // they end inside the box, a little in from its sides
  for (const x of [-bw / 2 + 0.008, bw / 2 - 0.003]) b.add(plate, oil, [x, 0, 0], undefined, undefined, true);
  plate.dispose();

  // controller box with one door
  const bh = H - e.box;
  const by = e.box + bh / 2;
  b.bevel(grey(), bw, bh, e.boxD - 0.018, 0.004, [0, by, zf - 0.018 - (e.boxD - 0.018) / 2], undefined, true);
  b.box(cavity(), bw - 0.012, bh - 0.012, 0.002, [0, by, zf - 0.0172]);
  b.bevel(grey(), bw - 0.004, bh - 0.004, 0.015, 0.004, [0, by, zf - 0.0075], undefined, true);
  for (const k of [0.15, 0.85]) b.cyl(greyDark(), 0.006, 0.006, 0.07, 12, [-bw / 2 + 0.004, e.box + bh * k, zf - 0.008]);
  b.disc(brushedSteel(), 0.015, 0.006, 20, [bw / 2 - 0.05, e.box + bh * 0.42, zf + 0.003]);
  b.box(darkSteel(), 0.003, 0.014, 0.001, [bw / 2 - 0.05, e.box + bh * 0.42, zf + 0.0064]);
  nameplate(b, ls, t, 0.34, [0, H - 0.16, zf]);
  ls.add(b, signMaterial('DANGER', ['Hazardous voltage', 'Elevator personnel only'], 0.24, 0.135), 0.24, 0.135, [0, H - 0.38, zf]);
  stubs(b, s, 0.03);
}

// ---------------------------------------------------------------- junction box

/** `rain`: the weatherproof box, with a shield over the seam of its cover. */
export function drawJunction(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText, rain = false) {
  const { W, H, D, y0 } = s;
  const y = y0 + H / 2;
  if (rain) {
    b.box(grey(), W + 0.014, 0.003, 0.036, [0, y0 + H + 0.0005, D / 2 - 0.006], [0.2, 0, 0], true);
    b.box(grey(), W + 0.014, 0.012, 0.002, [0, y0 + H - 0.009, D / 2 + 0.011]);
  }
  b.bevel(grey(), W, H, D - 0.004, 0.003, [0, y, -0.002], undefined, true);
  // screw cover with a turned edge
  b.bevel(grey(), W + 0.006, H + 0.006, 0.016, 0.003, [0, y, D / 2 - 0.008], undefined, true);
  const n = W > 0.5 ? 3 : 2;
  const pts: V3[] = [];
  for (let i = 0; i < n; i++) for (const e of [-1, 1]) pts.push([e * (W / 2 - 0.014), y - H / 2 + 0.02 + ((H - 0.04) * i) / (n - 1), D / 2]);
  for (const p of pts) {
    b.disc(brushedSteel(), 0.0065, 0.003, 18, [p[0], p[1], p[2] + 0.0015]);
    b.box(darkSteel(), 0.009, 0.0016, 0.0008, [p[0], p[1], p[2] + 0.0031], [0, 0, p[1] * 7]);
  }
  for (const e of [-1, 1])
    for (const k of [1, 0.72, 0.46]) b.torus(greyDark(), Math.min(0.036, D * 0.26) * k, 0.0012, [e * (W / 2 + 0.0002), y - H * 0.2, -0.012], [0, Math.PI / 2, 0]);
  // mounting ears
  for (const e of [-1, 1]) for (const v of [-1, 1]) b.box(greyDark(), 0.03, 0.024, 0.003, [e * W * 0.32, y + v * (H / 2 + 0.01), -D / 2 + 0.002]);
  const pw = Math.min(0.3, W - 0.07);
  nameplate(b, ls, t, pw, [0, y + H * 0.19, D / 2]);
  const sw = Math.min(0.24, W * 0.62);
  ls.add(b, signMaterial('WARNING', ['Hazardous voltage', 'Load terminals inside'], sw, sw * 0.5), sw, sw * 0.5, [0, y - H * 0.23, D / 2]);
  stubs(b, s, Math.min(0.05, W * 0.06));
}

// ---------------------------------------------------------------- stand of a box outdoors

/** Posts and rails of slotted strut on rubber feet, behind a box that has no wall. */
export function drawStand(b: Batch, s: LoadSize) {
  if (!(s.y0 > 0)) return;
  const o = outline(s);
  const t = 0.041;
  const z = -s.D / 2 - t * 1.5;
  const x = o.W / 2 - t / 2 - 0.002;
  const top = s.y0 + s.H;
  for (const e of [-1, 1]) {
    b.box(conduit(), t, top - 0.06, t, [e * x, 0.06 + (top - 0.06) / 2, z], undefined, true);
    b.box(cavity(), 0.021, top - 0.1, 0.001, [e * x, 0.08 + (top - 0.1) / 2, z + t / 2 + 0.0006]);
    b.box(conduit(), t, t, o.D - 0.01, [e * x, 0.04, 0], undefined, true);
    for (const k of [-1, 1]) b.bevel(rubber(), 0.09 > o.W / 2 ? o.W / 2 - 0.01 : 0.09, 0.0195, 0.09, 0.004, [e * (o.W / 2 - 0.046), 0.00975, k * (o.D / 2 - 0.05)]);
    // corner plate that holds the post on the foot
    b.box(conduit(), 0.004, 0.09, 0.09, [e * (x - t / 2 - 0.003), 0.1, z + 0.02]);
  }
  for (const k of [0.14, 0.86]) {
    const y = s.y0 + s.H * k;
    b.box(conduit(), o.W - 0.004, t, t, [0, y, z + t], undefined, true);
    for (const e of [-1, 1]) b.box(cavity(), 0.001, 0.021, 0.021, [e * (o.W / 2 - 0.0014), y, z + t]);
  }
}
