/** The still parts of vehicle chargers. Frame: floor level, front +z. */
import * as THREE from 'three';
import { blackPlastic, brushedSteel, cableJacket, darkSteel, glass, printMaterial, SANS, signMaterial, textMaterial, type Batch, type V3 } from '@openline3d/scene-kit';
import { leverHandle, perforated, sheet } from '../shared/critical/cabinet';
import type { LabelSheet } from '../shared/labelSheet';
import { slots } from '../shared/slots';
import { cavity, conduit, hexBolts } from '../shared/steelwork';
import { paint } from '../ups/hardware';
import { nameplate, stubs, tube, type LoadText } from './common';
import { outline, SLIM, type LoadSize } from './sizes';

const shell = () => paint('#dfe2e1', 0.42, 0.08, 0.7);
const trim = () => paint('#3a3f44', 0.45, 0.16, 0.7);
const graphite = () => paint('#5d6367', 0.44, 0.2, 0.8);
const FACE: V3 = [Math.PI / 2, 0, 0];

/** How far the grip of a parked connector hangs away from the upright. */
const TILT = 0.92;
/** A charging connector parked in its holder: nose in the holder at the frame origin, grip hanging down and forward. */
function connector(b: Batch, k: number) {
  b.cyl(blackPlastic(), 0.036 * k, 0.041 * k, 0.026, 32, [0, 0, 0.013], FACE);
  b.push([0, 0, 0.03 + 0.012 * k], [TILT, 0, 0]);
  // head, neck, grip and the sleeve where the cable enters, each a little slimmer
  b.bevel(blackPlastic(), 0.058 * k, 0.056 * k, 0.066 * k, 0.014 * k, [0, 0, 0.008 * k], undefined, true);
  b.cyl(blackPlastic(), 0.019 * k, 0.025 * k, 0.05 * k, 24, [0, 0, 0.06 * k], FACE, true);
  b.cyl(darkSteel(), 0.0185 * k, 0.0185 * k, 0.062 * k, 24, [0, 0, 0.112 * k], FACE, true);
  b.cyl(blackPlastic(), 0.0135 * k, 0.0195 * k, 0.03 * k, 24, [0, 0, 0.157 * k], FACE, true);
  // release button on the thumb side
  b.bevel(blackPlastic(), 0.016 * k, 0.012 * k, 0.026 * k, 0.004 * k, [0, 0.022 * k, 0.074 * k]);
  b.pop();
}
/** A point on the axis of the grip, `l` from its head, in the same frame. */
const along = (k: number, l: number): V3 => [0, -Math.sin(TILT) * l * k, 0.03 + 0.012 * k + Math.cos(TILT) * l * k];
/** The cable inside the sleeve and the first stretch outside it, so that it leaves in line with the grip. */
const leaving = (k: number, [x, y, z]: V3): V3[] => [0.165, 0.215].map((l) => [x, y + along(k, l)[1], z + along(k, l)[2]]);

export function drawEvWall(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  const { W, H, D, y0 } = s;
  b.push([0, 0, outline(s).back]);
  b.box(trim(), W - 0.03, H - 0.03, 0.012, [0, y0 + H / 2, -D / 2 + 0.006]);
  b.bevel(shell(), W, H, D - 0.012, 0.014, [0, y0 + H / 2, 0.006], undefined, true);
  b.bevel(glass(), 0.15, 0.09, 0.004, 0.0015, [0, y0 + H - 0.085, D / 2 + 0.0005]);
  const c: V3 = [0, y0 + 0.13, D / 2 + 0.001];
  b.cyl(trim(), 0.052, 0.056, 0.008, 36, [c[0], c[1], D / 2 + 0.002], FACE);
  b.push(c);
  connector(b, 0.72);
  b.pop();
  // the cable makes two turns under the box and ends in a gland at the bottom
  const p: V3[] = [...leaving(0.72, c)];
  for (let i = 0; i <= 18; i++) {
    const a = 1.05 + (i / 8) * Math.PI * 2;
    const k = 1 - i * 0.006;
    p.push([Math.sin(a) * 0.152 * k, y0 - 0.29 + Math.cos(a) * 0.2 * k, D / 2 + 0.065 - i * 0.0072]);
  }
  p.push([W * 0.32, y0 - 0.075, -0.006], [W * 0.3, y0 - 0.01, -0.01]);
  tube(b, cableJacket(), p, 0.0095, 200);
  b.cyl(blackPlastic(), 0.017, 0.014, 0.03, 18, [W * 0.3, y0 - 0.014, -0.01]);
  // hook that carries the coil
  b.bevel(trim(), 0.05, 0.05, 0.012, 0.004, [0, y0 - 0.075, -D / 2 + 0.006]);
  b.cyl(trim(), 0.013, 0.013, D + 0.05, 16, [0, y0 - 0.115, 0.024], FACE);
  nameplate(b, ls, t, 0.15, [0, y0 + H - 0.172, D / 2]);
  stubs(b, s, 0.017);
  b.pop();
}

/** Measures of the two floor-standing chargers. */
export function evFace(s: LoadSize) {
  const back = -s.D / 2;
  if (s.W < 1) {
    const zf = back + SLIM.d;
    return { wide: false, back, zf, x: 0, bw: SLIM.w, panelW: 0.46, screen: [0.27, 0.2], screenAt: [0, 1.42, zf + 0.0072] as V3, holdY: 1.0, holdX: 0.145 } as const;
  }
  const zf = back + 0.2 + 0.614;
  const x = 0.0765;
  return { wide: true, back, zf, x, bw: 0.88, panelW: 0.43, screen: [0.118, 0.078], screenAt: [x - 0.09, 1.255, zf + 0.0256] as V3, holdY: 1.22, holdX: -0.4665 } as const;
}

export function drawEvPost(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  if (s.W < 1) drawSlim(b, ls, s, t);
  else drawCabinet(b, ls, s, t);
}

function drawSlim(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  const f = evFace(s);
  const { H } = s;
  const { bw, zf } = f;
  const D = SLIM.d;
  const zc = f.back + D / 2;
  b.box(trim(), bw - 0.012, 0.1, D - 0.012, [0, 0.05, zc], undefined, true);
  b.bevel(graphite(), bw, H - 0.1 - 0.05, D, 0.01, [0, 0.102 + (H - 0.154) / 2, zc], undefined, true);
  b.bevel(trim(), bw, 0.046, D, 0.006, [0, H - 0.023, zc], undefined, true);
  const y0 = 0.86;
  const y1 = 1.66;
  b.bevel(glass(), f.panelW, y1 - y0, 0.008, 0.003, [0, (y0 + y1) / 2, zf + 0.002], undefined, true);
  for (const e of [-1, 1]) {
    const x = e * f.holdX;
    b.bevel(trim(), 0.125, 0.15, 0.012, 0.005, [x, f.holdY, zf + 0.009]);
    b.push([x, f.holdY, zf + 0.0152]);
    connector(b, 0.95);
    b.pop();
    // arm at the top corner; the cable hangs from its end, beside the body
    const ox = e * (bw / 2 + SLIM.arm - 0.022);
    const ay = H - 0.09;
    const az = zf - 0.045;
    b.bevel(trim(), SLIM.arm + 0.012, 0.045, 0.06, 0.008, [e * (bw / 2 + SLIM.arm / 2 - 0.006), ay, az], undefined, true);
    b.cyl(blackPlastic(), 0.02, 0.0165, 0.05, 20, [ox, ay - 0.045, az]);
    tube(
      b,
      cableJacket(),
      [
        ...leaving(0.95, [x, f.holdY, zf + 0.0152]),
        [x + e * 0.02, 0.6, zf + 0.142],
        [x + e * 0.055, 0.34, zf + 0.135],
        [x + e * 0.115, 0.16, zf + 0.11],
        [(x + ox) / 2 + e * 0.05, 0.115, zf + 0.07],
        [ox - e * 0.012, 0.22, zf + 0.02],
        [ox, 0.5, az + 0.012],
        [ox, 1.1, az],
        [ox, ay - 0.05, az],
      ],
      0.0135,
      140,
    );
  }
  b.push([0, 0, f.back], [0, Math.PI, 0]);
  sheet(b, graphite(), [-bw / 2 + 0.03, bw / 2 - 0.03, 0.14, H - 0.08], 0.0015, 0.004);
  hexBolts(
    b,
    brushedSteel(),
    [-1, 1].flatMap((e) => [0.3, 0.95, 1.6].map((y): V3 => [e * (bw / 2 - 0.05), y, 0.0015])),
    0.006,
  );
  b.pop();
  // over the glass, where no cable passes in front of it from any side
  nameplate(b, ls, t, 0.24, [0, (y1 + H - 0.05) / 2 - 0.002, zf]);
  ls.add(b, signMaterial('WARNING', ['Hazardous voltage', 'Trained service people only'], 0.2, 0.11), 0.2, 0.11, [0, 0.62, zf]);
}

/** Sheet metal rain roof: an upright edge, then four slopes to a flat top. */
function roof(b: Batch, w: number, d: number, y: number, skirt: number, h: number, at: [x: number, z: number]) {
  b.box(shell(), w, skirt, d, [at[0], y + skirt / 2, at[1]], undefined, true);
  const cone = new THREE.CylinderGeometry(Math.SQRT1_2 * 0.82, Math.SQRT1_2, 1, 4, 1);
  cone.rotateY(Math.PI / 4);
  const g = cone.toNonIndexed();
  g.scale(w, h, d);
  g.computeVertexNormals();
  b.add(g, shell(), [at[0], y + skirt + h / 2, at[1]], undefined, undefined, true);
  cone.dispose();
  g.dispose();
}

/** The printed plate round the screen and the buttons: what to do, and which button is which. */
const instructions = (w: number, h: number) =>
  printMaterial('charger-instructions', w, h, (g, W, H) => {
    const m = W / w;
    g.fillStyle = '#f1f2ee';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d2226';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = `700 ${0.021 * m}px ${SANS}`;
    g.fillText('1  Plug in', 0.245 * m, 0.08 * m);
    g.fillText('2  Press start', 0.245 * m, 0.125 * m);
    g.textAlign = 'center';
    g.font = `700 ${0.012 * m}px ${SANS}`;
    g.fillText('STOP', 0.29 * m, 0.407 * m);
    g.fillText('START', 0.375 * m, 0.407 * m);
  });

function drawCabinet(b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) {
  const f = evFace(s);
  const { x, bw, zf } = f;
  const d = 0.614;
  const zc = zf - d / 2;
  const left = x - bw / 2;
  b.box(shell(), bw - 0.01, 0.23, d - 0.01, [x, 0.115, zc], undefined, true);
  b.bevel(shell(), bw, 1.652, d, 0.004, [x, 0.232 + 0.826, zc], undefined, true);
  roof(b, 0.973, 0.733, 1.885, 0.035, s.H - 1.92, [x, (0.416 - 0.317) / 2]);
  hexBolts(
    b,
    brushedSteel(),
    [-0.36, -0.12, 0.12, 0.36].map((v): V3 => [x + v, 1.845, zf]),
    0.006,
  );

  // front door with the operator plate, hinged on the left
  const dw = 0.82;
  const dx = x + 0.01;
  const zd = zf + 0.016;
  b.box(cavity(), dw + 0.004, 1.389, 0.002, [dx, 1.1075, zf + 0.0006]);
  b.bevel(shell(), dw, 1.385, 0.0145, 0.003, [dx, 1.1075, zf + 0.0088], undefined, true);
  for (const y of [0.55, 1.1, 1.66]) b.cyl(brushedSteel(), 0.006, 0.006, 0.09, 14, [dx - dw / 2 - 0.004, y, zf + 0.008]);
  leverHandle(b, dx + dw / 2 - 0.065, 1.03, zd);
  const px = x - 0.01;
  ls.add(b, instructions(f.panelW, 0.46), f.panelW, 0.46, [px, 1.16, zd], { d: 0.002, back: '#f1f2ee' });
  const wx = f.screenAt[0];
  b.bevel(glass(), 0.15, 0.27, 0.004, 0.0015, [wx, 1.205, zd + 0.0062]);
  for (const [i, c] of (['#c1121f', '#1f8a43'] as const).entries()) {
    const bx = px + 0.075 + i * 0.085;
    b.cyl(brushedSteel(), 0.021, 0.021, 0.005, 32, [bx, 1.02, zd + 0.006], FACE);
    ls.disc(b, c, 0.0165, 0.008, 28, [bx, 1.02, zd + 0.0115], 0.0155);
  }
  nameplate(b, ls, t, 0.32, [px, 0.79, zd]);
  ls.add(b, signMaterial('WARNING', ['Hazardous voltage', 'Trained service people only'], 0.22, 0.12), 0.22, 0.12, [px, 0.61, zd]);

  // connector holder on the left side; the cable hangs from an elbow above it and passes in front of it
  const hx = f.holdX;
  b.push([hx, f.holdY, 0], [0.16, 0, 0]);
  b.bevel(shell(), 0.199, 0.24, 0.2, 0.004, [0, 0, 0], undefined, true);
  b.box(cavity(), 0.13, 0.14, 0.002, [-0.026, -0.02, 0.1004]);
  ls.add(b, textMaterial('COMBO', 0.09, 0.02, '#26292c', '#f1f1ec'), 0.09, 0.02, [-0.026, 0.088, 0.1005], { d: 0.0008 });
  b.pop();
  const cx = hx - 0.026;
  const nose: V3 = [cx, f.holdY - 0.035, 0.106];
  b.push(nose);
  connector(b, 1.15);
  b.pop();
  const ex = left - 0.045;
  const ez = 0.155;
  b.cyl(conduit(), 0.034, 0.034, 0.012, 24, [left - 0.006, 1.79, ez], [0, 0, Math.PI / 2]);
  tube(
    b,
    conduit(),
    [
      [left, 1.79, ez],
      [left - 0.02, 1.789, ez],
      [ex + 0.006, 1.778, ez],
      [ex, 1.752, ez],
      [ex, 1.7, ez],
    ],
    0.0235,
    40,
    20,
  );
  b.cyl(conduit(), 0.028, 0.028, 0.03, 20, [ex, 1.7, ez]);
  // it is stiff, so the loop swings out to the front before it turns up again
  tube(
    b,
    cableJacket(),
    [
      ...leaving(1.15, nose),
      [cx, 0.84, 0.345],
      [cx + 0.004, 0.6, 0.41],
      [cx + 0.014, 0.35, 0.43],
      [cx + 0.03, 0.14, 0.385],
      [cx + 0.05, 0.055, 0.3],
      [ex - 0.012, 0.075, 0.215],
      [ex - 0.002, 0.2, 0.168],
      [ex, 0.5, ez],
      [ex, 1.1, ez],
      [ex, 1.7, ez],
    ],
    0.0165,
    170,
  );

  // back: louver panel beside the box of the air filter
  b.push([0, 0, zf - d], [0, Math.PI, 0]);
  b.bevel(shell(), 0.4, 1.29, 0.045, 0.006, [0.127, 1.085, 0.0225], undefined, true);
  b.push([0.127, 0, 0.045]);
  for (let i = 0; i < 15; i++) {
    b.box(cavity(), 0.29, 0.02, 0.002, [0, 0.5 + i * 0.083, 0.0012]);
    b.box(shell(), 0.29, 0.05, 0.004, [0, 0.53 + i * 0.083, 0.016], [-0.62, 0, 0]);
  }
  b.pop();
  b.bevel(shell(), 0.38, 0.7, 0.198, 0.005, [-0.305, 1.4, 0.099], undefined, true);
  b.box(cavity(), 0.33, 0.15, 0.001, [-0.305, 1.64, 0.1984]);
  perforated(b, '#c6cac9', 0.33, 0.15, [-0.305, 1.64, 0.1998]);
  hexBolts(
    b,
    brushedSteel(),
    [-1, 1].flatMap((e) => [1.09, 1.4, 1.72].map((y): V3 => [-0.305 + e * 0.176, y, 0.198])),
    0.005,
  );
  hexBolts(
    b,
    brushedSteel(),
    [-1, 1].flatMap((e) => [0.5, 1.085, 1.67].map((y): V3 => [0.127 + e * 0.18, y, 0.045])),
    0.005,
  );
  b.pop();
  // side: service cover with pressed vents, over the plinth
  b.push([x + bw / 2, 0, zc], [0, Math.PI / 2, 0]);
  slots(b, shell(), d * 0.55, 0.36, 8);
  b.pop();
}
