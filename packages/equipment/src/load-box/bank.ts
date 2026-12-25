/** The still parts of a load bank, by the photographs and drawings of outdoor units. Frame: floor level, front +z. */
import { bezelMaterial, blackPlastic, brushedSteel, cableJacket, darkSteel, signMaterial, textMaterial, type Batch, type V3 } from '@openline3d/scene-kit';
import { perforated, sheet, swingHandle, type Rect } from '../shared/critical/cabinet';
import type { LabelSheet } from '../shared/labelSheet';
import { cavity, conduit, hexBolts } from '../shared/steelwork';
import { paint } from '../ups/hardware';
import { nameplate, tube, type LoadText } from './common';
import { bankWidth, bankX, type LoadSize } from './sizes';

/** The small banks come in light grey, the large ones in RAL 7042. */
const finish = (small: boolean) => (small ? { color: '#c6cccd', steel: paint('#c6cccd', 0.5, 0.12, 0.6) } : { color: '#969d9f', steel: paint('#969d9f', 0.52, 0.15, 0.62) });
const FACE: V3 = [Math.PI / 2, 0, 0];
/** Thickness of a hinged door on the body. */
const DOOR = 0.02;

/** Measures of one cabinet. The control box stands out in front of the body. */
export function bankFace(s: LoadSize) {
  const w = bankWidth(s);
  const small = s.H < 1.6;
  const out = small ? 0.31 : 0.24;
  const body = w - 0.07;
  const back = -s.D / 2 + 0.03;
  const zf = s.D / 2 - out;
  const ctrl = small ? { w: 0.4, h: 0.42, y: 1.17 } : { w: 0.46, h: 0.52, y: 1.44 };
  return {
    small,
    w,
    body,
    back,
    foot: 0.11,
    zf,
    ctrl: { ...ctrl, x: body / 2 - ctrl.w / 2 - 0.012, d: out - 0.02 },
    /** centre of the screen on the front of the control box */
    screen: [-0.035, ctrl.h * 0.19] as const,
    roof: { d: zf - back - 0.24, z: (zf + back) / 2 },
  };
}

/** A hinged door, with a screened opening for the cooling air. Frame facing +z, face of the body at 0. */
function door(b: Batch, small: boolean, [x0, x1, y0, y1]: Rect, grille: Rect | null, handleY: number | null) {
  const { color, steel } = finish(small);
  b.box(cavity(), x1 - x0 + 0.006, y1 - y0 + 0.006, 0.002, [(x0 + x1) / 2, (y0 + y1) / 2, 0.0008]);
  sheet(b, steel, [x0, x1, y0, y1], DOOR, DOOR - 0.003, grille ? [grille] : [], true);
  if (grille) {
    const w = grille[1] - grille[0];
    const h = grille[3] - grille[2];
    perforated(b, color, w + 0.006, h + 0.006, [(grille[0] + grille[1]) / 2, (grille[2] + grille[3]) / 2, DOOR - 0.006]);
  }
  for (const k of [0.12, 0.5, 0.88]) b.cyl(darkSteel(), 0.0065, 0.0065, 0.08, 14, [x0 - 0.004, y0 + (y1 - y0) * k, DOOR - 0.006]);
  if (handleY !== null) swingHandle(b, x1 - 0.045, handleY, DOOR);
}

/** Hood over a vent: a shallow box that is open below. */
function hood(b: Batch, small: boolean, x: number, y: number, w: number, z: number) {
  const { steel } = finish(small);
  b.bevel(steel, w, 0.12, 0.03, 0.003, [x, y, z + 0.015], undefined, true);
  b.box(cavity(), w - 0.012, 0.002, 0.024, [x, y - 0.0605, z + 0.014]);
}

function cabinet(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText, first: boolean) {
  const f = bankFace(s);
  const { H } = s;
  const { back, body, foot, small, zf } = f;
  const depth = zf - back;
  const zc = (zf + back) / 2;
  const { color, steel } = finish(small);

  // skid: two channels along the front and back, on feet with bolt holes
  const web = foot - 0.02;
  for (const e of [-1, 1]) {
    const z = zc + e * (depth / 2 - 0.05);
    const at = body * 0.24;
    const half = 0.085;
    for (const [a, c] of [
      [-body / 2 + 0.01, -at - half],
      [-at + half, at - half],
      [at + half, body / 2 - 0.01],
    ] as const)
      b.box(steel, c - a, web, 0.006, [(a + c) / 2, 0.01 + web / 2, z + e * 0.03], undefined, true);
    b.box(steel, body - 0.02, 0.008, 0.066, [0, foot - 0.005, z]);
    for (const c of [-1, 1]) for (const k of [-1, 1]) b.box(steel, 0.005, web, 0.062, [c * at + k * (half + 0.002), 0.01 + web / 2, z]);
    b.box(cavity(), body - 0.03, web - 0.01, 0.004, [0, 0.012 + web / 2, z - e * 0.034]);
    for (const x of [-1, 1]) {
      b.box(steel, 0.1, 0.01, 0.13, [x * (f.w / 2 - 0.05), 0.005, z], undefined, true);
      b.cyl(cavity(), 0.009, 0.009, 0.001, 16, [x * (f.w / 2 - 0.02), 0.0103, z]);
    }
  }

  const lip = 0.045;
  b.bevel(steel, body, H - foot - lip, depth, 0.004, [0, foot + (H - foot - lip) / 2, zc], undefined, true);
  // roof: a rim round the stainless screen where the hot air leaves
  const { d: rd, z: rz } = f.roof;
  const rw = body - 0.14;
  b.box(cavity(), rw + 0.004, 0.003, rd + 0.004, [0, H - lip + 0.003, rz]);
  perforated(b, '#b9bec0', rw, rd, [0, H - 0.012, rz], [-Math.PI / 2, 0, 0]);
  for (const e of [-1, 1]) {
    b.box(steel, 0.07, lip - 0.001, depth, [e * (body / 2 - 0.035), H - lip / 2, zc], undefined, true);
    b.box(steel, rw, lip - 0.001, (depth - rd) / 2, [0, H - lip / 2, rz + e * (rd / 2 + (depth - rd) / 4)], undefined, true);
  }
  for (let i = 1; i < 4; i++) b.box(steel, rw, 0.012, 0.012, [0, H - 0.02, rz - rd / 2 + (rd * i) / 4]);
  if (!small) for (const e of [-1, 1]) for (const z of [back + 0.09, zf - 0.09]) b.torus(conduit(), 0.024, 0.006, [e * (body / 2 + 0.001), H - 0.09, z], [0, Math.PI / 2, 0]);

  // front: one door beside the strip that carries the control box, its cord and the terminals of the test leads
  const y0 = foot + 0.03;
  const y1 = H - lip - 0.03;
  const g0 = y0 + 0.07;
  const gh = small ? 0.27 : 0.42;
  const strip = first ? f.ctrl.w * 0.62 : 0;
  b.push([0, 0, zf]);
  const right = body / 2 - 0.02 - strip;
  const x0 = -body / 2 + 0.02;
  door(b, small, [x0, right, y0, y1], [x0 + 0.06, right - 0.06, g0, g0 + gh], first ? f.ctrl.y - f.ctrl.h / 2 - 0.16 : H * 0.5);
  b.pop();

  for (const e of [-1, 1]) {
    b.push([(e * body) / 2, 0, zc], [0, (e * Math.PI) / 2, 0]);
    sheet(b, steel, [-depth / 2 + 0.05, depth / 2 - 0.05, y0, y1], 0.004, 0.003, [[-depth / 2 + 0.12, depth / 2 - 0.12, g0, g0 + gh]]);
    b.box(cavity(), depth - 0.22, gh + 0.02, 0.0006, [0, g0 + gh / 2, 0.0008]);
    perforated(b, color, depth - 0.236, gh + 0.004, [0, g0 + gh / 2, 0.0024]);
    hexBolts(
      b,
      conduit(),
      [-1, 1].flatMap((x) => [y0 + 0.04, (y0 + y1) / 2, y1 - 0.04].map((y): V3 => [x * (depth / 2 - 0.075), y, 0.004])),
      0.006,
    );
    hood(b, small, 0, y1 - 0.12, depth * 0.62, 0.004);
    ls.add(b, signMaterial('CAUTION', ['Hot surface', 'Keep air paths clear'], 0.2, 0.11), 0.2, 0.11, [0, H * 0.6, 0.004]);
    b.pop();
  }

  // back: the door in front of the main cable connection
  b.push([0, 0, back], [0, Math.PI, 0]);
  door(b, small, [-body / 2 + 0.02, body / 2 - 0.02, y0, y1], null, H * 0.5);
  hood(b, small, 0, y1 - 0.12, body * 0.55, DOOR);
  ls.add(b, signMaterial('DANGER', ['Hazardous voltage', 'Main cable connection'], 0.24, 0.135), 0.24, 0.135, [0, H * 0.62, DOOR]);
  b.pop();

  const c = f.ctrl;
  if (first) {
    b.bevel(steel, c.w, c.h, c.d - 0.022, 0.004, [c.x, c.y, zf + 0.001 + (c.d - 0.022) / 2], undefined, true);
    const zd = zf + c.d;
    b.box(cavity(), c.w - 0.02, c.h - 0.02, 0.003, [c.x, c.y, zd - 0.0205]);
    b.bevel(steel, c.w + 0.004, c.h + 0.004, 0.018, 0.004, [c.x, c.y, zd - 0.009], undefined, true);
    for (const e of [-1, 1]) {
      b.cyl(brushedSteel(), 0.0075, 0.0075, 0.004, 18, [c.x - c.w / 2 + 0.024, c.y + e * (c.h / 2 - 0.03), zd + 0.002], FACE);
      b.box(cavity(), 0.0016, 0.009, 0.0008, [c.x - c.w / 2 + 0.024, c.y + e * (c.h / 2 - 0.03), zd + 0.0042]);
      b.cyl(darkSteel(), 0.005, 0.005, 0.06, 12, [c.x + c.w / 2 + 0.002, c.y + e * c.h * 0.32, zd - 0.018]);
    }
    b.push([c.x, c.y, zd]);
    b.bevel(bezelMaterial(), 0.246, 0.176, 0.008, 0.003, [f.screen[0], f.screen[1], 0.004]);
    const by = -c.h * 0.19;
    const word = (words: string, w: number, x: number, fill = BLACK_TEXT) => ls.add(b, textMaterial(words, w, 0.013, ...fill), w, 0.013, [x, by + 0.045, 0], { d: 0.0008 });
    // emergency stop on its yellow plate, lit rocker for control power, toggle that drops the load
    const [ex, px, lx] = [-c.w * 0.31, -c.w * 0.02, c.w * 0.27];
    word('EMERGENCY STOP', 0.096, ex, ['#b3201f', '#ffffff']);
    word('CONTROL POWER', 0.088, px);
    word('LOAD DUMP', 0.066, lx);
    ls.disc(b, '#e6b800', 0.031, 0.002, 36, [ex, by, 0.001]);
    b.cyl(blackPlastic(), 0.0165, 0.0165, 0.016, 24, [ex, by, 0.01], FACE);
    ls.disc(b, '#c1121f', 0.0205, 0.015, 32, [ex, by, 0.0255], 0.0185);
    b.bevel(blackPlastic(), 0.032, 0.056, 0.006, 0.002, [px, by, 0.003]);
    ls.box(b, '#1f8a43', 0.022, 0.0215, 0.004, [px, by + 0.0118, 0.0072]);
    ls.box(b, '#a81c1c', 0.022, 0.0215, 0.007, [px, by - 0.0118, 0.0084]);
    b.disc(brushedSteel(), 0.0115, 0.004, 6, [lx, by, 0.002]);
    b.cyl(brushedSteel(), 0.0024, 0.0042, 0.024, 14, [lx, by + 0.0045, 0.0145], [Math.PI / 2 - 0.35, 0, 0]);
    b.pop();
    // cord from the box down into the body
    const cy = c.y - c.h / 2;
    const cx = c.x + c.w * 0.19;
    const cz = zf + c.d * 0.45;
    const gy = y0 + gh * 0.55;
    b.cyl(blackPlastic(), 0.014, 0.012, 0.03, 18, [cx, cy - 0.013, cz]);
    b.cyl(blackPlastic(), 0.012, 0.014, 0.026, 18, [cx + 0.02, gy, zf + 0.013], FACE);
    tube(
      b,
      cableJacket(),
      [
        [cx, cy - 0.02, cz],
        [cx, cy - 0.09, cz],
        [cx + 0.008, cy - 0.3, zf + 0.055],
        [cx + 0.014, gy + 0.16, zf + 0.03],
        [cx + 0.02, gy + 0.045, zf + 0.05],
        [cx + 0.02, gy, zf + 0.045],
        [cx + 0.02, gy, zf + 0.02],
      ],
      0.0075,
      80,
    );
  }
  const dc = (x0 + right) / 2;
  const free = first ? c.x - c.w / 2 - x0 - 0.03 : right - x0 - 0.1;
  const pw = Math.min(small ? 0.24 : 0.36, free);
  const nx = first ? x0 + 0.015 + free / 2 : dc;
  const ny = small ? 1.24 : 1.58;
  const sw = Math.min(0.24, pw * 0.8);
  if (first) nameplate(b, ls, t, pw, [nx, ny, zf + DOOR]);
  ls.add(b, signMaterial('WARNING', ['Hot air from top', 'Keep clear above'], sw, sw * 0.55), sw, sw * 0.55, [nx, ny - pw * 0.22 - sw * 0.28 - 0.03, zf + DOOR]);
}

const BLACK_TEXT = ['#17191b', '#f1f1ec'] as [string, string];

export function drawBank(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  for (let i = 0; i < s.count; i++) {
    b.push([bankX(s, i), 0, 0]);
    cabinet(b, ls, s, t, i === 0);
    b.pop();
  }
}
