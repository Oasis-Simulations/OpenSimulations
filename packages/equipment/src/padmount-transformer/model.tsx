import * as THREE from 'three';
import { volts as voltText, voltsPair } from '@openline3d/core';
import {
  bevel,
  brushedSteel,
  built,
  coatedMaterial,
  Parts,
  Pick,
  plateMaterial,
  once,
  printTexture,
  fitText,
  SANS,
  signMaterial,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { LabelSheet } from '../shared/labelSheet';
import { cavity, grime, groundPad, hexBolts, oldZinc, padlock } from '../shared/steelwork';
import { padSizeFor, type PadSize } from './sizes';
import type { PadmountProps } from './spec';

/** Munsell 7GY 3.29/1.5, the pad-mounted green of IEEE C57.12.28, set by eye against photographs of units in daylight. */
const green = () => coatedMaterial('#4c6150', 0.4, 0.08, 0.85);
/** The same paint where it is horizontal: chalked by the sun. */
const greenTop = () => once('pad-green-top', () => new THREE.MeshStandardMaterial({ color: '#566a5a', roughness: 0.74, metalness: 0.02, envMapIntensity: 0.5 }));

/** Painted figures, as a utility stencils them: no plate, no border. */
const stencil = (text: string, w: number, h: number) =>
  once(`pad-stencil|${text}|${w}|${h}`, () => {
    const map = printTexture(w, h, (g, W, H) => {
      g.fillStyle = '#e6e3d4';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      fitText(g, text, W / 2, H * 0.53, W * 0.94, H * 0.9, 700, SANS);
    });
    return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
  });

/** Pentahead bolt in its recessed cup: only the utility's socket fits it. */
function penta(b: Batch, x: number, y: number, z: number) {
  b.cyl(green(), 0.026, 0.026, 0.016, 28, [x, y, z + 0.008], [Math.PI / 2, 0, 0], true);
  b.ring(green(), 0.018, 0.026, 28, [x, y, z + 0.016]);
  b.circle(cavity(), 0.019, 24, [x, y, z + 0.002]);
  b.cyl(brushedSteel(), 0.0095, 0.0105, 0.01, 5, [x, y, z + 0.007], [Math.PI / 2, 0, 0]);
}

function leaf(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number, hinge: -1 | 1) {
  const w = x1 - x0 - 0.006;
  const h = y1 - y0 - 0.008;
  const x = (x0 + x1) / 2;
  const y = (y0 + y1) / 2;
  b.bevel(green(), w, h, 0.03, 0.005, [x, y, z + 0.015], undefined, true);
  // hemmed edge that stiffens the sheet
  for (const s of [-1, 1]) {
    b.box(green(), 0.012, h - 0.05, 0.003, [x + s * (w / 2 - 0.02), y, z + 0.0312]);
    b.box(green(), w - 0.05, 0.012, 0.003, [x, y + s * (h / 2 - 0.02), z + 0.0312]);
  }
  const hx = hinge < 0 ? x0 + 0.002 : x1 - 0.002;
  for (const f of [0.1, 0.5, 0.9]) {
    b.cyl(oldZinc(), 0.0095, 0.0095, 0.11, 14, [hx, y0 + (y1 - y0) * f, z + 0.036]);
    b.cyl(oldZinc(), 0.0115, 0.0115, 0.006, 14, [hx, y0 + (y1 - y0) * f + 0.058, z + 0.036]);
  }
}

/** Pressed-steel radiator plates between a top and a bottom header, on the wall the frame faces. */
function radiator(b: Batch, w: number, h: number, depth: number, y: number) {
  const pitch = 0.046;
  const n = Math.max(2, Math.floor(w / pitch));
  const gap = Math.min(0.05, depth * 0.3);
  const d = depth - gap;
  const plate = bevel(0.011, h, d, 0.004);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w / n) * (i + 0.5);
    b.add(plate, green(), [x, y, gap + d / 2], undefined, undefined, true);
    // oil channels pressed into each plate, seen on the outer edge
    b.cyl(green(), 0.009, 0.009, h - 0.02, 8, [x, y, gap + d - 0.009]);
  }
  for (const s of [-1, 1]) {
    const hy = y + s * (h / 2 - 0.05);
    b.cyl(green(), 0.03, 0.03, w, 16, [0, hy, gap + 0.018], [0, 0, Math.PI / 2]);
    for (const x of [-w * 0.32, w * 0.32]) b.cyl(green(), 0.028, 0.028, gap + 0.02, 14, [x, hy, (gap + 0.02) / 2], [Math.PI / 2, 0, 0]);
  }
  // tie rods that keep the plates apart
  if (d > 0.12) for (const s of [-0.5, 0, 0.5]) b.box(green(), w - 0.01, 0.008, 0.008, [0, y + s * h * 0.62, depth - 0.012]);
}

interface Text extends PadmountProps {
  tag: string;
}

function shell(key: string, s: PadSize, t: Text) {
  return built(key, (b) => {
    const ls = new LabelSheet();
    const { H, W, D, cabD, tankD } = s;
    // the lid is the widest part of the compartments, the walls stand back under its lip
    const cab = s.cab - 0.05;
    const front = D / 2;
    const zd = front - 0.055; // plane the doors sit on
    const zb = front - cabD; // back of the compartments, front wall of the tank
    const lid = 0.045;
    const sill = H > 1.6 ? 0.24 : 0.12;
    const top = H - lid - 0.012;
    const tankW = cab - 0.06;
    const tankH = H - 0.07;
    const zr = zb - tankD; // rear wall of the tank
    const rear = zr + D / 2; // room for rear radiators
    const side = (W - tankW) / 2;

    // ---------------------------------------------------------- compartments
    b.box(green(), cab, top, zd - zb, [0, top / 2, (zd + zb) / 2], undefined, true);
    b.box(green(), cab + 0.012, 0.03, 0.05, [0, 0.016, zd - 0.012]);
    const x0 = -cab / 2 + 0.012;
    const xm = -s.cab / 2 + s.hv;
    const x1 = cab / 2 - 0.012;
    const y0 = sill;
    const y1 = top - 0.02;
    b.box(cavity(), x1 - x0 + 0.004, y1 - y0 + 0.004, 0.002, [0, (y0 + y1) / 2, zd + 0.001]);
    leaf(b, x0, xm, y0, y1, zd + 0.002, -1);
    leaf(b, xm, x1, y0, y1, zd + 0.002, 1);
    const zf = zd + 0.032;
    // the low-voltage door laps the high-voltage one, so it has to open first
    b.box(green(), 0.045, y1 - y0 - 0.03, 0.006, [xm - 0.002, (y0 + y1) / 2, zf + 0.003]);

    // three-point latch handle in a dished pocket, hasp and pentahead bolts
    const hx = xm + 0.13;
    const hy = Math.min(y0 + (y1 - y0) * 0.5, 1.05);
    b.bevel(green(), 0.13, 0.24, 0.008, 0.003, [hx, hy, zf + 0.004], undefined, true);
    b.box(cavity(), 0.094, 0.204, 0.002, [hx, hy, zf + 0.0085]);
    b.box(green(), 0.084, 0.194, 0.002, [hx, hy, zf + 0.009]);
    b.cyl(oldZinc(), 0.017, 0.017, 0.03, 18, [hx, hy + 0.06, zf + 0.02], [Math.PI / 2, 0, 0]);
    b.bevel(oldZinc(), 0.024, 0.17, 0.012, 0.004, [hx, hy - 0.008, zf + 0.036]);
    b.box(brushedSteel(), 0.006, 0.05, 0.03, [hx + 0.03, hy - 0.05, zf + 0.022]);
    padlock(b, [hx + 0.03, hy - 0.052, zf + 0.034], 0.95);
    penta(b, hx, hy + 0.17, zf);
    // the bolt of the high-voltage door is behind the lap: nobody reaches it before the low-voltage door is open

    // lid of the compartments: sloped to the front, with a turned-down edge
    const tilt = 0.035;
    b.push([0, H - lid / 2 - 0.012, (front + zb) / 2 - 0.005], [tilt, 0, 0]);
    b.bevel(greenTop(), cab + 0.05, 0.012, cabD - 0.004, 0.003, [0, lid / 2 - 0.006, 0], undefined, true);
    b.box(green(), cab + 0.047, lid, 0.005, [0, -0.002, cabD / 2 - 0.006]);
    for (const e of [-1, 1]) b.box(green(), 0.005, lid, cabD - 0.01, [e * (cab / 2 + 0.021), -0.002, 0]);
    b.pop();

    // --------------------------------------------------------------- tank
    b.bevel(green(), tankW, tankH - 0.06, tankD, 0.012, [0, 0.06 + (tankH - 0.06) / 2, zb - tankD / 2], undefined, true);
    b.box(green(), tankW + 0.05, 0.012, tankD + 0.02, [0, tankH + 0.006, zb - tankD / 2 - 0.01], undefined, true);
    b.box(greenTop(), tankW + 0.046, 0.002, tankD - 0.004, [0, tankH + 0.013, zb - tankD / 2 - 0.004]);
    // base channels with jacking and skid pads
    for (const e of [-1, 1]) b.box(green(), 0.09, 0.06, tankD + 0.02, [e * (tankW / 2 - 0.1), 0.03, zb - tankD / 2], undefined, true);
    b.box(cavity(), tankW - 0.3, 0.056, tankD - 0.04, [0, 0.032, zb - tankD / 2]);
    // seam weld where cover meets wall, stiffeners on the sides
    for (const e of [-1, 1]) {
      const wall: V3 = [(e * tankW) / 2, 0, zb - tankD / 2];
      b.push(wall, [0, (e * Math.PI) / 2, 0]);
      const lug = tankH - 0.16;
      for (const x of [-tankD / 2 + 0.1, tankD / 2 - 0.1]) {
        b.bevel(green(), 0.03, 0.11, 0.05, 0.005, [x, lug, 0.025], undefined, true);
        b.cyl(green(), 0.022, 0.022, 0.05, 16, [x, lug + 0.05, 0.045], [0, 0, Math.PI / 2]);
      }
      if (side > 0.12) {
        const rw = tankD * 0.78;
        b.push([e * tankD * 0.08, 0, 0]);
        radiator(b, rw, tankH * 0.62, side - 0.002, tankH * 0.5);
        b.pop();
      }
      b.pop();
    }
    b.push([0, 0, zr], [0, Math.PI, 0]);
    if (rear > 0.05) radiator(b, tankW * 0.86, tankH * 0.64, rear - 0.004, tankH * 0.5);
    groundPad(b, [-tankW / 2 + 0.16, 0.17, 0], 0);
    if (rear < 0.05) {
      // small tanks cool through plain walls with a pressed stiffener
      for (const x of [-tankW * 0.25, tankW * 0.25]) b.bevel(green(), 0.06, tankH * 0.7, 0.016, 0.006, [x, tankH * 0.5, 0.008]);
    }
    const sw = Math.min(0.26, tankW * 0.2);
    if (rear < 0.05) ls.add(b, warning(sw), sw, sw * 0.62, [0, tankH * 0.62, 0]);
    b.pop();
    for (const e of [-1, 1]) {
      b.push([(e * cab) / 2, 0, (zd + zb) / 2], [0, (e * Math.PI) / 2, 0]);
      const w = Math.min(0.3, (zd - zb) * 0.66);
      ls.add(b, warning(w), w, w * 0.62, [0, Math.min(1.35, H * 0.72), 0]);
      b.pop();
    }

    // tank cover: handhole, pressure relief device, fill plug
    const zc = zb - tankD / 2;
    const hw = Math.min(0.56, tankW * 0.36);
    const hd = Math.min(0.32, tankD * 0.55);
    b.bevel(greenTop(), hw, 0.014, hd, 0.003, [-tankW * 0.18, tankH + 0.021, zc], undefined, true);
    for (const e of [-1, 1])
      for (const f of [-1, -0.33, 0.33, 1]) b.cyl(brushedSteel(), 0.008, 0.008, 0.01, 6, [-tankW * 0.18 + f * (hw / 2 - 0.025), tankH + 0.032, zc + e * (hd / 2 - 0.022)]);
    const px = tankW * 0.26;
    b.cyl(green(), 0.06, 0.07, 0.03, 28, [px, tankH + 0.028, zc]);
    b.cyl(oldZinc(), 0.075, 0.085, 0.022, 28, [px, tankH + 0.052, zc]);
    b.cyl(brushedSteel(), 0.03, 0.06, 0.018, 24, [px, tankH + 0.066, zc]);
    b.cyl(brushedSteel(), 0.024, 0.024, 0.03, 6, [tankW * 0.4, tankH + 0.028, zc + tankD * 0.2]);

    // --------------------------------------------------------------- labels
    const lvX = (xm + x1) / 2 + 0.03;
    const pw = Math.min(0.46, (x1 - xm) * 0.7);
    const ph = pw * 0.42;
    const lines = [
      t.tag,
      [t.kva && `${Number(t.kva.toFixed(1))} kVA`, voltsPair(t.vHigh, t.vLow)].filter(Boolean).join('   '),
      [t.zPct && `${t.zPct}% Z`, t.from && `FED FROM ${t.from}`].filter(Boolean).join('   '),
    ].filter(Boolean);
    ls.add(b, plateMaterial(lines, pw, ph, '#17191b', '#f1f1ec', 0.48), pw, ph, [lvX, y1 - 0.12 - ph / 2, zf], { d: 0.003, back: '#17191b' });
    hexBolts(
      b,
      brushedSteel(),
      [-1, 1].map((e): V3 => [lvX + e * (pw / 2 - 0.013), y1 - 0.12 - ph / 2, zf + 0.003]),
      0.003,
    );
    // a plate of its own, in letters as large as those of the tag plate: this is not the size of the real unit
    if (t.note) ls.add(b, plateMaterial([t.note], pw, pw * 0.12, '#e8c33a', '#17191b', 0.7), pw, pw * 0.12, [lvX, y1 - 0.145 - ph - pw * 0.06, zf], { d: 0.003, back: '#e8c33a' });
    // the order a utility uses, down the middle of the high-voltage door: size, voltage, warning
    const hvX = (x0 + xm) / 2;
    let y = y1 - 0.17;
    if (t.kva) {
      const text = String(Number(t.kva.toFixed(1)));
      b.plane(stencil(text, 0.34, 0.12), 0.34, 0.12, [hvX, y, zf + 0.0008]);
      y -= 0.13;
    }
    if (t.vLow) b.plane(stencil(voltText(t.vLow).replace(' V', ' VOLTS'), 0.3, 0.06), 0.3, 0.06, [hvX, y, zf + 0.0008]);
    const ww = 0.34;
    ls.add(b, warning(ww), ww, ww * 0.62, [hvX, y - 0.08 - ww * 0.31, zf]);
    ls.add(b, signMaterial('DANGER', [t.vHigh ? `${voltText(t.vHigh)} inside` : 'Hazardous voltage inside', 'Qualified persons only'], 0.24, 0.12), 0.24, 0.12, [
      hvX,
      y0 + 0.16,
      zf,
    ]);

    // dirt splashed off the ground, streaks under the lid
    const gh = H * 0.28;
    b.plane(grime('rise', 3), x1 - x0, gh, [0, y0 + gh / 2 + 0.004, zf + 0.0042]);
    b.plane(grime('rise', 4), cab, sill, [0, sill / 2, zd + 0.0008]);
    b.plane(grime('run', 5), x1 - x0, gh, [0, y1 - gh / 2 - 0.004, zf + 0.0042]);
    for (const e of [-1, 1]) b.plane(grime('rise', 5), zd - zb, gh, [e * (cab / 2 + 0.0008), gh / 2, (zd + zb) / 2], [0, (e * Math.PI) / 2, 0]);
  });
}

const warning = (w: number) => signMaterial('WARNING', ['Hazardous voltage inside', 'Shock, burn or death. Keep out.', 'If open or unlocked, tell the owner'], w, w * 0.62);

export function padmountParts(p: PadmountProps, tag: string) {
  const s = padSizeFor(p.kva);
  return shell(`padmount|${s.kva}|${tag}|${JSON.stringify(p)}`, s, { ...p, tag });
}

export function PadmountTransformer({ unit }: UnitModelProps) {
  return (
    <Pick id={unit.ids[0]!}>
      <Parts parts={padmountParts(unit.props as unknown as PadmountProps, unit.tag)} />
    </Pick>
  );
}
