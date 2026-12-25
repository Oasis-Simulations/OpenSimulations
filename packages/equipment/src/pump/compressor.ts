/** Rotary screw air compressor package: everything inside one sound enclosure. */
import * as THREE from 'three';
import { blackPlastic, brass, brushedSteel, buttonBlack, buttonRed, darkSteel, rubber, type Batch } from '@openline3d/scene-kit';
import { conduit } from '../shared/steelwork';
import { along, pipe } from '../shared/piping';
import { tintBox, tintDisc, type LabelSheet } from '../shared/sheet';
import { paint } from '../ups/hardware';
import type { CompressorLayout } from './spec';

const skin = () => paint('#c9ccca', 0.48, 0.1, 0.65);
const trim = () => paint('#43525e', 0.48, 0.14, 0.75);

export interface CompressorMarks {
  fan: { x: number; y: number; z: number; r: number };
  panel: { x: number; y: number; z: number; w: number; h: number };
  plate: [number, number];
}
const doorCount = (w: number) => (w > 1.5 ? 3 : 2);
export function compressorMarks(l: CompressorLayout): CompressorMarks {
  const [w, h, d] = l.size;
  const r = Math.min(d * 0.34, h * 0.24);
  const bw = w - 0.03;
  const dw = bw / doorCount(w);
  return { fan: { x: w / 2 - 0.075, y: h * 0.62, z: 0, r }, panel: { x: -bw / 2 + dw / 2, y: h * 0.76, z: d / 2, w: 0.2, h: 0.13 }, plate: [bw / 2 - dw / 2, h * 0.79] };
}

const SKID = 0.11;
const ROOF = 0.035;
/** Radius of a latch disc. */
export const LATCH = 0.013;
/** Colour band across the top of the doors, and the heights of the latches. The upper ones stay below the band on a low package. */
export function doorMarks(h: number) {
  const roof = h - ROOF;
  const body = roof - SKID;
  const band = { h: Math.max(0.05, h * 0.045), y: roof - 0.035 - h * 0.02 };
  return { band, latches: [SKID + body * 0.08, Math.min(SKID + body * 0.92, band.y - band.h / 2 - LATCH - 0.005)] as const };
}

export function buildCompressor(b: Batch, l: CompressorLayout, sheet: LabelSheet) {
  const [w, h, d] = l.size;
  const s = skin();
  const t = trim();
  const k = compressorMarks(l);
  const skid = SKID;
  const roof = h - ROOF;
  const zf = d / 2 - 0.022;
  const inD = d - 0.044;
  const bodyH = roof - skid;
  const bw = w - 0.03;

  // skid with fork pockets
  b.box(t, w, 0.02, inD, [0, skid - 0.01, 0]);
  for (const z of [-1, 1]) {
    const pocket = Math.min(0.2, w * 0.18);
    const at = w * 0.22;
    b.box(t, w - 2 * at - pocket, skid - 0.02, 0.03, [0, (skid - 0.02) / 2, z * (inD / 2 - 0.015)], undefined, true);
    for (const e of [-1, 1]) {
      const len = w / 2 - at - pocket / 2;
      b.box(t, len, skid - 0.02, 0.03, [e * (w / 2 - len / 2), (skid - 0.02) / 2, z * (inD / 2 - 0.015)], undefined, true);
      b.box(t, pocket, 0.012, 0.03, [e * at, 0.006, z * (inD / 2 - 0.015)]);
    }
  }
  tintBox(b, '#0a0b0c', w - 0.08, skid - 0.03, inD - 0.08, [0, (skid - 0.03) / 2 + 0.004, 0]);

  // enclosure: rear, left end, and an open frame at the right end for the cooling fan
  b.box(s, bw, bodyH, 0.02, [0, skid + bodyH / 2, -inD / 2 + 0.01], undefined, true);
  b.box(s, 0.02, bodyH, inD, [-bw / 2 + 0.01, skid + bodyH / 2, 0], undefined, true);
  b.box(s, bw, 0.02, inD, [0, roof - 0.01, 0], undefined, true);
  b.box(s, bw, bodyH, 0.012, [0, skid + bodyH / 2, zf - 0.02], undefined, true);
  b.bevel(t, w, 0.034, d - 0.02, 0.008, [0, h - 0.0185 - 0.0045, 0], undefined, true);

  // right end: panel with a round opening
  const hole = new THREE.Shape();
  hole.moveTo(-inD / 2, skid);
  hole.lineTo(inD / 2, skid);
  hole.lineTo(inD / 2, roof);
  hole.lineTo(-inD / 2, roof);
  hole.closePath();
  const o = new THREE.Path();
  o.absarc(0, k.fan.y, k.fan.r + 0.018, 0, Math.PI * 2, true);
  hole.holes.push(o);
  const end = new THREE.ExtrudeGeometry(hole, { depth: 0.012, bevelEnabled: false, curveSegments: 40 });
  b.add(end, s, [bw / 2 - 0.012, 0, 0], [0, Math.PI / 2, 0], undefined, true);
  end.dispose();
  tintBox(b, '#0b0c0d', 0.004, 2 * k.fan.r + 0.1, Math.min(inD - 0.05, 2 * k.fan.r + 0.1), [bw / 2 - 0.16, k.fan.y, 0]);
  const shroud = new THREE.CylinderGeometry(k.fan.r + 0.018, k.fan.r + 0.018, 0.14, 36, 1, true);
  shroud.scale(-1, 1, 1);
  b.add(shroud, darkSteel(), [bw / 2 - 0.085, k.fan.y, 0], along('x'));
  shroud.dispose();
  // wire guard
  const gx = bw / 2 + 0.004;
  for (let i = 1; i <= 6; i++) b.torus(blackPlastic(), ((k.fan.r + 0.012) * i) / 6, 0.0026, [gx, k.fan.y, 0], [0, Math.PI / 2, 0]);
  for (let i = 0; i < 4; i++) b.box(blackPlastic(), 0.004, 2 * k.fan.r + 0.05, 0.005, [gx, k.fan.y, 0], [(i * Math.PI) / 4, 0, 0]);
  b.cyl(blackPlastic(), 0.03, 0.03, 0.008, 20, [gx, k.fan.y, 0], along('x'));

  // front: three service panels
  const doors = doorCount(w);
  const dw = bw / doors;
  const louver = (x: number, y: number, lw: number, n: number) => {
    tintBox(b, '#15181a', lw, n * 0.026 + 0.012, 0.0015, [x, y, zf + 0.0095]);
    for (let i = 0; i < n; i++) b.box(s, lw, 0.003, 0.022, [x, y + (i - (n - 1) / 2) * 0.026, zf + 0.013], [0.75, 0, 0]);
    for (const e of [-1, 1]) b.box(s, 0.012, n * 0.026 + 0.024, 0.02, [x + (e * (lw + 0.01)) / 2, y, zf + 0.0125]);
    for (const e of [-1, 1]) b.box(s, lw + 0.022, 0.012, 0.02, [x, y + e * (n * 0.013 + 0.01), zf + 0.0125]);
  };
  const { band, latches } = doorMarks(h);
  for (let i = 0; i < doors; i++) {
    const x = -bw / 2 + dw * (i + 0.5);
    b.bevel(s, dw - 0.008, bodyH - 0.02, 0.022, 0.006, [x, skid + bodyH / 2, zf - 0.003]);
    for (const ly of latches) {
      for (const e of [-1, 1]) {
        tintDisc(b, '#15181a', LATCH, 0.004, 16, [x + e * (dw / 2 - 0.045), ly, zf + 0.0095]);
        tintBox(b, '#b9bec2', 0.003, 0.014, 0.001, [x + e * (dw / 2 - 0.045), ly, zf + 0.0122]);
      }
    }
    // recessed pull, lower on a small package, where the panel and its signs take the middle
    const py = skid + bodyH * (h < 1.2 ? 0.4 : 0.5);
    tintBox(b, '#1d2123', 0.1, 0.03, 0.002, [x, py, zf + 0.0088]);
    b.box(s, 0.1, 0.007, 0.012, [x, py + 0.017, zf + 0.012], [0.4, 0, 0]);
  }
  // service panels on the rear and on the left end
  for (let i = 0; i < doors; i++) {
    const x = -bw / 2 + dw * (i + 0.5);
    b.bevel(s, dw - 0.008, bodyH - 0.02, 0.01, 0.004, [x, skid + bodyH / 2, -inD / 2 - 0.004]);
    for (const f of [0.08, 0.92]) for (const e of [-1, 1]) tintDisc(b, '#15181a', 0.013, 0.004, 16, [x + e * (dw / 2 - 0.045), skid + bodyH * f, -inD / 2 - 0.0105]);
  }
  b.bevel(s, inD - 0.06, bodyH * 0.5, 0.01, 0.004, [-bw / 2 - 0.004, skid + bodyH * 0.28, 0], [0, Math.PI / 2, 0]);
  for (const f of [0.07, 0.49]) for (const e of [-1, 1]) tintDisc(b, '#15181a', 0.013, 0.004, 16, [-bw / 2 - 0.0105, skid + bodyH * f, e * (inD / 2 - 0.075)], [0, 0, Math.PI / 2]);
  const rows = Math.max(5, Math.floor((bodyH * 0.22) / 0.026));
  louver(bw / 2 - dw / 2, skid + bodyH * 0.24, dw * 0.7, rows);
  if (doors === 3) louver(0, skid + bodyH * 0.24, dw * 0.7, rows);
  for (let i = 0; i < doors; i++) b.box(t, dw - 0.012, band.h, 0.003, [-bw / 2 + dw * (i + 0.5), band.y, zf + 0.0098]);

  // control panel
  const p = k.panel;
  b.bevel(blackPlastic(), p.w + 0.05, p.h + 0.11, 0.02, 0.006, [p.x, p.y - 0.028, zf + 0.0115]);
  for (const [dx, m] of [
    [-0.075, buttonBlack()],
    [-0.03, buttonBlack()],
  ] as const) {
    b.cyl(brushedSteel(), 0.015, 0.015, 0.004, 20, [p.x + dx, p.y - p.h / 2 - 0.034, zf + 0.0235], along('z'));
    b.cyl(m, 0.011, 0.011, 0.008, 20, [p.x + dx, p.y - p.h / 2 - 0.034, zf + 0.027], along('z'));
  }
  b.cyl(brushedSteel(), 0.017, 0.017, 0.006, 20, [p.x + 0.065, p.y - p.h / 2 - 0.034, zf + 0.0245], along('z'));
  b.cyl(buttonRed(), 0.019, 0.017, 0.016, 24, [p.x + 0.065, p.y - p.h / 2 - 0.034, zf + 0.034], along('z'));
  sheet.put(b, 'plate', [k.plate[0], k.plate[1], zf + 0.0095]);
  sheet.put(b, 'volt', [p.x, p.y - p.h / 2 - 0.16, zf + 0.0095]);

  // roof: outlet grille, supply conduit hub, air outlet with its valve
  const hubX = -w / 2 + Math.min(0.3, w * 0.2);
  b.cyl(conduit(), 0.045, 0.045, 0.012, 8, [hubX, h - 0.004, -d * 0.1]);
  const gw = Math.min(w * 0.42, 1);
  tintBox(b, '#15181a', gw, 0.003, d * 0.6, [w * 0.14, h - 0.0035, 0]);
  const slats = Math.max(6, Math.round((d * 0.6) / 0.05));
  for (let i = 0; i < slats; i++) b.box(t, gw + 0.008, 0.004, 0.02, [w * 0.14, h - 0.003, -d * 0.3 + (d * 0.6 * (i + 0.5)) / slats]);
  // air outlet at the rear of the left end
  const ax = -w / 2 + 0.006;
  const ay = skid + bodyH * 0.72;
  const az = -d * 0.24;
  const ar = Math.min(0.038, 0.016 + w * 0.009);
  const mat = brass();
  b.cyl(t, ar * 2, ar * 2, 0.012, 8, [ax + 0.006, ay, az], along('x'));
  pipe(
    b,
    conduit(),
    [
      [ax + 0.02, ay, az],
      [ax - 0.0, ay, az],
    ],
    ar,
    0.01,
    14,
  );
  b.cyl(mat, ar * 1.35, ar * 1.35, 0.012, 6, [ax, ay, az], along('x'));
  b.circle(rubber(), ar * 0.8, 18, [ax - 0.0066, ay, az], [0, -Math.PI / 2, 0]);
}
