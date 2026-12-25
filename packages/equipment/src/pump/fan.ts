/** Belt driven centrifugal fan with its motor inside the base. */
import * as THREE from 'three';
import { brushedSteel, darkSteel, rubber, type Batch } from '@openline3d/scene-kit';
import { conduit } from '../shared/steelwork';
import { along, disconnectStand, pipe, tefcMotor } from '../shared/piping';
import type { LabelSheet } from '../shared/sheet';
import { paint as coat } from '../ups/hardware';
import { boxPaint, dataPlate, enamel, guardMesh, motorPaint } from './shaft';
import type { FanLayout } from './spec';

const IN = 0.0254;
/** Outlet frame in front of the housing; its face is where the duct of the building starts. */
const FRAME = 0.0062;
const paint = () => coat('#8796a0', 0.5, 0.12, 0.7);

export interface FanMarks {
  y: number;
  x: number;
  /** front of the housing, sheave plane, inlet end */
  zf: number;
  zb: number;
  zi: number;
  ri: number;
  big: number;
  small: number;
  /** motor shaft */
  ym: number;
  xm: number;
}
export function fanMarks(l: FanLayout): FanMarks {
  const r = l.row;
  const zf = l.zh + (r.CC * IN) / 2;
  const front = l.size[2] / 2;
  const big = Math.min(r.L * IN * 0.24, 0.34);
  return {
    y: r.A * IN,
    x: l.xs,
    zf,
    zb: front - 0.115,
    zi: l.zh - r.DD * IN,
    ri: (r.R * IN) / 2,
    big,
    small: big * 0.62,
    ym: 0.07 + l.frame.D * IN,
    xm: l.xs,
  };
}

/** Outline of the housing seen from the drive side: a spiral that opens to a level outlet on the right. */
function outline(l: FanLayout, grow = 0): THREE.Shape {
  const r = l.row;
  const B = r.B * IN;
  const step = (r.B - r.D) * IN;
  const s = new THREE.Shape();
  const out = r.C * IN - FRAME;
  s.moveTo(out, B + grow);
  s.lineTo(0, B + grow);
  const n = 110;
  for (let i = 1; i <= n; i++) {
    // from the top round the left side to the cut-off under the outlet
    const a = Math.PI / 2 + (i / n) * Math.PI * 1.42;
    const R = B - step * (i / n) * 2.84 + grow;
    s.lineTo(Math.cos(a) * R, Math.sin(a) * R);
  }
  s.lineTo(r.C * IN * 0.93, (r.B - r.S) * IN - grow);
  s.lineTo(out, (r.B - r.S) * IN - grow);
  s.closePath();
  return s;
}

export function buildFan(b: Batch, l: FanLayout, sheet: LabelSheet) {
  const r = l.row;
  const c = paint();
  const k = fanMarks(l);
  const cc = r.CC * IN;
  const { x, y } = k;

  // scroll and its two rims
  const body = new THREE.ExtrudeGeometry(outline(l), { depth: cc - 0.03, bevelEnabled: false });
  b.add(body, c, [x, y, l.zh - cc / 2 + 0.015], undefined, undefined, true);
  body.dispose();
  const rim = new THREE.ExtrudeGeometry(outline(l, 0.022), { depth: 0.006, bevelEnabled: false });
  for (const z of [l.zh - cc / 2 + 0.009, l.zh + cc / 2 - 0.015]) b.add(rim, c, [x, y, z]);
  rim.dispose();
  // angle stiffeners across the flat sides, and eyes to lift it by
  for (const z of [l.zh - cc / 2 + 0.004, l.zh + cc / 2 - 0.004]) {
    const e = z > l.zh ? 1 : -1;
    for (const f of [0.42, 0.74]) b.box(c, r.C * IN * 0.9, 0.004, 0.028, [x + r.C * IN * 0.52, y + r.B * IN * f, z + e * 0.014]);
    b.box(c, 0.004, r.B * IN * 0.94, 0.028, [x, y + r.B * IN * 0.52, z + e * 0.014]);
  }
  for (const f of [0.12, 0.8]) b.torus(darkSteel(), 0.024, 0.007, [x + r.C * IN * f, y + r.B * IN + 0.024, l.zh]);
  // outlet frame with a dark throat behind it
  const xo = x + r.C * IN - FRAME;
  const oh = r.S * IN;
  const oy = y + (r.B - r.S / 2) * IN;
  b.box(rubber(), 0.002, oh - 0.03, cc - 0.06, [xo + 0.0012, oy, l.zh]);
  for (const s of [-1, 1]) {
    b.box(c, 0.038, oh + 0.02, 0.005, [xo - 0.018, oy, l.zh + s * (cc / 2 - 0.012)]);
    b.box(c, 0.005, oh, 0.03, [xo - 0.0025 + 0.006, oy, l.zh + s * (cc / 2 - 0.022)]);
    b.box(c, 0.005, 0.03, cc - 0.014, [xo + 0.0035, oy + s * (oh / 2 - 0.015), l.zh]);
  }
  // inspection door on the scroll, low on the left
  const da = Math.PI * 1.12;
  const dr = (r.B - (r.B - r.D) * ((1.12 - 0.5) / 1.42) * 2.84) * IN;
  b.push([x + Math.cos(da) * dr, y + Math.sin(da) * dr, l.zh], [0, 0, da]);
  b.bevel(c, 0.014, Math.min(0.32, dr * 0.5), Math.min(0.3, cc * 0.6), 0.004, [0.004, 0, 0]);
  b.pop();

  // inlet: sleeve with a flared edge toward the rear
  b.cyl(c, k.ri, k.ri, l.zh - cc / 2 - k.zi, 40, [x, y, (l.zh - cc / 2 + k.zi) / 2], along('z'), true);
  const inside = new THREE.CylinderGeometry(k.ri - 0.004, k.ri - 0.004, l.zh - cc / 2 - k.zi, 40, 1, true);
  inside.scale(-1, 1, 1);
  b.add(inside, darkSteel(), [x, y, (l.zh - cc / 2 + k.zi) / 2], along('z'));
  inside.dispose();
  b.torus(c, k.ri, 0.008, [x, y, k.zi + 0.008]);
  b.circle(rubber(), k.ri, 40, [x, y, l.zh - cc / 2 + 0.007], [0, Math.PI, 0]);

  // base: two side frames, rails, and a cabinet of steel that carries bearings above and motor inside
  const half = (r.L * IN) / 2;
  const pz0 = k.zf + 0.02;
  const pz1 = k.zb - 0.09;
  const pw = Math.min(half * 2 - 0.12, k.big * 2.6 + 0.1);
  const bearingY = y - 0.075;
  const len = pz1 - pz0;
  const pm = (pz0 + pz1) / 2;
  for (const s of [-1, 1]) {
    b.box(c, 0.05, 0.05, k.zb - 0.03 - (l.zh - cc / 2), [x + s * (half - 0.025), 0.025, (k.zb - 0.03 + l.zh - cc / 2) / 2], undefined, true);
    for (const z of [l.zh - cc / 2 + 0.05, pm, k.zb - 0.1]) {
      b.cyl(conduit(), 0.009, 0.009, 0.02, 6, [x + s * (half - 0.025), 0.06, z]);
    }
    // housing legs
    b.box(c, 0.06, y - 0.2, 0.008, [x + s * (half - 0.05), (y - 0.2) / 2 + 0.04, l.zh + cc / 2 - 0.0]);
    b.box(c, 0.06, y - 0.2, 0.008, [x + s * (half - 0.05), (y - 0.2) / 2 + 0.04, l.zh - cc / 2 - 0.0]);
    b.box(c, 0.008, y - 0.2, 0.05, [x + s * (half - 0.022), (y - 0.2) / 2 + 0.04, l.zh + cc / 2 - 0.02]);
    b.box(c, 0.008, y - 0.2, 0.05, [x + s * (half - 0.022), (y - 0.2) / 2 + 0.04, l.zh - cc / 2 + 0.02]);
    // corner posts and a half height side sheet, so the motor stays in view
    for (const z of [pz0 + 0.025, pz1 - 0.025]) b.box(c, 0.05, bearingY - 0.06, 0.05, [x + s * (pw / 2 - 0.025), (bearingY - 0.06) / 2 + 0.03, z], undefined, true);
    const sh = (bearingY - 0.1) * 0.34;
    b.box(c, 0.006, sh, len - 0.1, [x + s * (pw / 2 - 0.02), bearingY - 0.05 - sh / 2, pm]);
  }
  for (const z of [l.zh - cc / 2 + 0.025, pz0 + 0.025, pz1 - 0.025]) b.box(c, half * 2 - 0.1, 0.05, 0.05, [x, 0.025, z]);
  b.box(c, pw, 0.05, len, [x, bearingY - 0.025, pm], undefined, true);
  // shaft with two pillow blocks
  b.cyl(brushedSteel(), 0.03, 0.03, k.zb + 0.02 - k.zf, 18, [x, y, (k.zb + 0.02 + k.zf) / 2], along('z'));
  b.cyl(c, k.big * 0.45, k.big * 0.45, 0.02, 28, [x, y, k.zf + 0.004], along('z'));
  const iron = enamel('#4c5358');
  for (const z of [pz0 + 0.07, pz1 - 0.06]) {
    b.bevel(iron, 0.24, 0.03, 0.07, 0.006, [x, y - 0.06, z]);
    b.cyl(iron, 0.062, 0.062, 0.066, 24, [x, y, z], along('z'));
    b.box(iron, 0.1, 0.05, 0.062, [x, y - 0.03, z]);
    for (const s of [-1, 1]) b.cyl(conduit(), 0.01, 0.01, 0.018, 6, [x + s * 0.095, y - 0.037, z]);
    b.cyl(brushedSteel(), 0.004, 0.004, 0.016, 8, [x, y + 0.068, z]);
  }

  // motor on slide rails
  const f = l.frame;
  b.push([k.xm, k.ym, k.zb + 0.012], [0, -Math.PI / 2, 0]);
  const m = tefcMotor(b, motorPaint(), f);
  for (const s of [-1, 1]) b.box(c, 0.05, k.ym - f.D * IN, pw - 0.04, [m.footX + (s * f.F2 * IN) / 2, -f.D * IN - (k.ym - f.D * IN) / 2, 0]);
  dataPlate(b, sheet, f, m);
  b.pop();

  // belt guard: solid rim, mesh faces, round both sheaves
  const g = enamel('#d9a514');
  const R = k.big + 0.04;
  const rr = k.small + 0.045;
  const pts: [number, number][] = [];
  const dy = y - k.ym;
  const tilt = Math.asin(Math.min(0.9, (R - rr) / dy));
  for (let i = 0; i <= 48; i++) {
    const a = -tilt + (i / 48) * (Math.PI + 2 * tilt);
    pts.push([y + Math.sin(a) * R, Math.cos(a) * R]);
  }
  for (let i = 0; i <= 30; i++) {
    const a = Math.PI + tilt + (i / 30) * (Math.PI - 2 * tilt);
    pts.push([k.ym + Math.sin(a) * rr, Math.cos(a) * rr]);
  }
  pts.push(pts[0]!);
  const gz = l.size[2] / 2 - 0.14;
  const gd = 0.135;
  for (let i = 1; i < pts.length; i++) {
    const [ay, ax] = pts[i - 1]!;
    const [by, bx] = pts[i]!;
    b.box(g, Math.hypot(bx - ax, by - ay) + 0.004, 0.004, gd, [x + (ax + bx) / 2, (ay + by) / 2, gz + gd / 2], [0, 0, Math.atan2(by - ay, bx - ax)]);
  }
  const face = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([py, px]) => new THREE.Vector2(px, py))));
  const uv = face.getAttribute('uv');
  const ps = face.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ps.getX(i) / 0.12, ps.getY(i) / 0.12);
  b.add(face, guardMesh(), [x, 0, gz + gd - 0.004]);
  face.dispose();
  for (const s of [-1, 1]) b.box(g, 0.03, 0.006, gz - pz1 + 0.04, [x + s * R * 0.72, bearingY - 0.02, (gz + pz1) / 2]);

  // disconnect with conduit up to the supply and across to the motor
  const st = l.stand;
  b.push([st.x, 0, st.z]);
  const s = disconnectStand(b, st.box, l.size[1], boxPaint(), false);
  sheet.put(b, 'plate', [s.x, s.cy + st.box.h * 0.2, s.front + 0.0014]);
  sheet.put(b, 'volt', [s.x, s.cy - st.box.h * 0.18, s.front + 0.0014]);
  const cr = st.box.a >= 400 ? 0.04 : st.box.a >= 200 ? 0.03 : 0.018;
  b.cyl(conduit(), cr, cr, l.size[1] - s.top, 18, [s.x, (l.size[1] + s.top) / 2, s.z]);
  for (const cy of [s.top + 0.011, s.bottom - 0.011]) b.cyl(conduit(), cr * 1.35, cr * 1.35, 0.022, 8, [s.x, cy, s.z]);
  b.pop();
  // the terminal box faces the disconnect
  const mx = k.xm - m.box[2];
  const my = k.ym + m.box[1];
  const mz = k.zb + 0.012 + m.box[0];
  const low = Math.max(0.06 + cr, my - 0.14);
  pipe(
    b,
    darkSteel(),
    [
      [st.x + s.x, s.bottom - 0.02, st.z + s.z],
      [st.x + s.x, low, st.z + s.z],
      [st.x + s.x + 0.12, low, mz],
      [mx, low, mz],
      [mx, my - 0.004, mz],
    ],
    cr,
    cr * 3,
    14,
    6,
  );
}
