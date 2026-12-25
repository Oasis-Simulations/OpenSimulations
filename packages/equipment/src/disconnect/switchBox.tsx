/** The enclosed switch as a drawing: used by the disconnect unit and by the rooftop connection of the load box. */
import { useRef } from 'react';
import * as THREE from 'three';
import {
  ansi61,
  ansi61Dark,
  blackPlastic,
  brushedSteel,
  built,
  darkSteel,
  fitText,
  once,
  Parts,
  plateMaterial,
  printMaterial,
  signMaterial,
  textMaterial,
  useDamped,
  type Batch,
  type V3,
} from '@openline3d/scene-kit';
import { NOT_KNOWN, UNKNOWN_FLAG, unknownLens } from '../shared/known';
import { LabelSheet } from '../shared/labelSheet';
import { conduit, hexBolts } from '../shared/steelwork';
import { HUB, hubRadius, leverY, type SwitchSize } from './sizes';

const gripRed = () => once('switch-grip', () => new THREE.MeshStandardMaterial({ color: '#b3201f', roughness: 0.46, metalness: 0.02 }));

const toggleGrey = () => once('switch-toggle-grey', () => new THREE.MeshStandardMaterial({ color: '#5a6066', roughness: 0.45, envMapIntensity: 0.7 }));

/** `lever`: safety switch with a handle on the right side. `toggle`: enclosed breaker whose own toggle comes through the cover. */
export type SwitchForm = 'lever' | 'toggle';
export interface SwitchText {
  /** tag, rating, supply */
  plate: string[];
  sign: string[];
}

/** Where the parts sit on the front, measured from the bottom of the box. */
export function switchFace(s: SwitchSize, form: SwitchForm) {
  const pw = Math.min(s.W > 0.8 ? 0.4 : 0.3, s.W - 0.04);
  const ph = pw * 0.4;
  const plateY = s.H - Math.max(0.05, s.H * 0.09) - ph / 2;
  const toggle = Math.min(1.1, Math.max(0.72, s.W / 0.3));
  const toggleY = s.H / 2;
  return {
    pw,
    ph,
    plateY,
    toggle,
    toggleY,
    leverY: leverY(s),
    leverL: Math.min(0.235, Math.max(0.15, s.outZ + 0.05)),
    pivotZ: s.D / 2 - 0.045,
    sideX: s.W / 2 + 0.012,
    signY: form === 'toggle' ? toggleY - 0.115 * toggle - 0.02 : plateY - ph / 2 - 0.02,
  };
}

/** The label on the cover beside the handle: which way is on, which way is off. */
const throwLabel = (w: number, h: number) =>
  printMaterial('switch-throw', w, h, (g, W, H) => {
    g.fillStyle = '#f4f4ef';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#c1201c';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, 'ON', W / 2, H * 0.1, W * 0.84, H * 0.13, 800);
    fitText(g, 'OFF', W / 2, H * 0.9, W * 0.84, H * 0.13, 800);
    g.fillRect(W * 0.46, H * 0.28, W * 0.08, H * 0.44);
    for (const [y, d] of [
      [0.2, 1],
      [0.8, -1],
    ] as const) {
      g.beginPath();
      g.moveTo(W / 2, H * y);
      g.lineTo(W * 0.24, H * (y + d * 0.09));
      g.lineTo(W * 0.76, H * (y + d * 0.09));
      g.fill();
    }
  });
/** The strip beside the toggle of a breaker, with the middle position it takes after a trip. */
const toggleLabel = (w: number, h: number) =>
  printMaterial('breaker-throw', w, h, (g, W, H) => {
    g.fillStyle = '#f4f4ef';
    g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [t, y, size, color] of [
      ['I  ON', 0.2, 0.13, '#15181b'],
      ['TRIPPED', 0.5, 0.085, '#15181b'],
      ['O  OFF', 0.8, 0.13, '#15181b'],
    ] as const) {
      g.fillStyle = color;
      fitText(g, t, W * 0.46, H * y, W * 0.76, H * size, 800);
      g.fillRect(W * 0.88, H * y - H * 0.008, W * 0.12, H * 0.016);
    }
  });

/** Frame: middle of the back-to-front depth, y = 0 at the bottom of the box. */
export function drawSwitchBox(b: Batch, ls: LabelSheet, s: SwitchSize, form: SwitchForm, text: SwitchText, hubs: readonly number[], rain: boolean) {
  const { W, H, D } = s;
  const f = switchFace(s, form);
  const zf = D / 2;
  const lid = 0.016;
  const lever = form === 'lever';

  if (lever) {
    const top = Math.max(0.022, H * 0.035);
    b.bevel(ansi61(), W, H, D - lid, 0.004, [0, H / 2, -lid / 2], undefined, true);
    // drawn cover: a flat flange with a raised pan
    const dh = H - top - 0.014;
    const dy = 0.01 + dh / 2;
    b.bevel(ansi61(), W - 0.006, dh, 0.006, 0.002, [0, dy, zf - lid + 0.0045], undefined, true);
    b.bevel(ansi61(), W - 0.04, dh - 0.04, 0.012, 0.006, [0, dy, zf - 0.006], undefined, true);
    b.box(ansi61Dark(), W - 0.004, 0.003, 0.004, [0, H - top + 0.0005, zf - lid + 0.003]);
    // the fixed lip above the door sheds drips; outdoors it is a full drip shield
    if (rain) {
      b.box(ansi61(), W + 0.024, 0.003, 0.05, [0, H - 0.006, zf + 0.004], [0.3, 0, 0], true);
      b.box(ansi61(), W + 0.024, 0.014, 0.003, [0, H - 0.02, zf + 0.0275]);
    } else b.bevel(ansi61(), W, top, lid, 0.004, [0, H - top / 2, zf - lid / 2]);
    // hinges down the left edge
    const nh = H > 1 ? 3 : 2;
    for (let i = 0; i < nh; i++) {
      const y = dy - dh * 0.36 + (dh * 0.72 * i) / (nh - 1);
      const k = Math.min(0.09, H * 0.12) / 3;
      for (const e of [-1, 0, 1]) b.cyl(ansi61(), 0.0058, 0.0058, k - 0.0012, 12, [-W / 2 - 0.001, y + e * k, zf - lid + 0.005]);
      b.cyl(brushedSteel(), 0.0032, 0.0032, 3 * k + 0.005, 8, [-W / 2 - 0.001, y, zf - lid + 0.005]);
    }
    // latch at the lower right, with the hole for a door lock
    for (const y of H > 1 ? [dy - dh * 0.32, dy + dh * 0.32] : [Math.max(0.045, dy - dh * 0.42)]) {
      b.box(conduit(), 0.003, 0.05, 0.026, [W / 2 + 0.002, y, zf - 0.02]);
      b.bevel(conduit(), 0.026, 0.044, 0.004, 0.001, [W / 2 - 0.009, y, zf + 0.0015]);
      b.disc(darkSteel(), 0.0042, 0.0006, 14, [W / 2 - 0.009, y - 0.01, zf + 0.004]);
    }
    hexBolts(
      b,
      brushedSteel(),
      [-1, 1].map((e): V3 => [e * (W / 2 - 0.014), H - top / 2, zf]),
      0.0035,
    );
  } else {
    // an enclosed breaker has a flat cover that screws hold, without hinges
    const t = 0.002;
    b.bevel(ansi61(), W - 0.004, H - 0.004, D - t - 0.0015, 0.003, [0, H / 2, -(t + 0.0015) / 2], undefined, true);
    b.bevel(ansi61(), W, H, t, 0.0008, [0, H / 2, zf - t / 2], undefined, true);
    const n = H > 0.7 ? 3 : 2;
    const pts: V3[] = [];
    for (const e of [-1, 1]) for (let i = 0; i < n; i++) pts.push([e * (W / 2 - 0.013), 0.035 + ((H - 0.07) * i) / (n - 1), zf]);
    for (const p of pts) b.cyl(brushedSteel(), 0.0042, 0.005, 0.0024, 12, [p[0], p[1], zf + 0.0012], [Math.PI / 2, 0, 0]);
  }
  // concentric knockouts low on the left side
  const kr = Math.min(0.045, D * 0.24, H * 0.09);
  for (const k of [1, 0.74, 0.5]) b.torus(ansi61Dark(), kr * k, 0.0012, [-W / 2 - 0.0002 + (lever ? 0 : 0.002), Math.max(0.08, H * 0.12), -0.01], [0, Math.PI / 2, 0]);
  // mounting ears under a box on the wall
  if (s.y0 > 0) for (const x of [-1, 1]) b.box(ansi61Dark(), 0.03, 0.02, 0.003, [x * W * 0.3, -0.008, -D / 2 + 0.002]);

  const r = hubRadius(s.a);
  for (const x of hubs) {
    b.cyl(conduit(), r * 1.28, r * 1.42, HUB * 0.55, 20, [x, H + HUB * 0.275, -D * 0.08]);
    b.cyl(conduit(), r * 1.12, r * 1.12, HUB, 20, [x, H + HUB / 2, -D * 0.08]);
  }

  ls.add(b, plateMaterial(text.plate, f.pw, f.ph, '#17191b', '#f1f1ec', 0.46), f.pw, f.ph, [0, f.plateY, zf], { d: 0.002, back: '#17191b' });
  // the throw label takes the edge beside the handle, the hazard sign the rest of the width
  const label = throwLabelAt(s, form);
  const lw = label.w;
  const lh = label.h;
  const free = lever ? W - 0.05 - lw - 0.006 : W - 0.055;
  const sw = Math.min(W > 0.8 ? 0.32 : 0.24, free);
  const sh = Math.min(sw * 0.56, f.signY - 0.035);
  if (sh > 0.03) ls.add(b, signMaterial('DANGER', text.sign, sw, sh), sw, sh, [lever ? -W / 2 + 0.025 + free / 2 : 0, f.signY - sh / 2, zf]);

  if (lever) {
    ls.add(b, throwLabel(lw, lh), lw, lh, [label.x, label.y, zf]);
    // escutcheon on the side wall, its two stops, and the padlock plate at the OFF end
    const y = f.leverY;
    b.bevel(ansi61Dark(), 0.012, f.leverL * 1.7, 0.075, 0.003, [W / 2 + 0.006, y, f.pivotZ], undefined, true);
    b.cyl(darkSteel(), 0.017, 0.017, 0.016, 20, [f.sideX + 0.006, y, f.pivotZ], [0, 0, Math.PI / 2]);
    b.push([f.sideX, 0, f.pivotZ], [0, Math.PI / 2, 0]);
    const tw = 0.044;
    ls.add(b, textMaterial('ON', tw, 0.02, '#f1f1ec', '#15181b'), tw, 0.02, [0, y + f.leverL * 0.68, 0], { d: 0.0008 });
    ls.add(b, textMaterial('OFF', tw, 0.02, '#f1f1ec', '#15181b'), tw, 0.02, [0, y - f.leverL * 0.68, 0], { d: 0.0008 });
    b.pop();
    b.push([f.sideX + 0.004, y - f.leverL * 0.45, f.pivotZ + 0.055]);
    b.box(conduit(), 0.004, 0.085, 0.05, [0, 0, 0]);
    for (const k of [-1, 0, 1]) b.cyl(darkSteel(), 0.0045, 0.0045, 0.0046, 14, [0, k * 0.024, 0.008], [0, 0, Math.PI / 2]);
    b.pop();
  } else {
    // the breaker's own black face in the opening of the cover, a label at its left, a padlock bracket over the slot
    const k = f.toggle;
    const x = TOGGLE_X * k;
    b.box(darkSteel(), 0.092 * k, 0.108 * k, 0.0006, [x, f.toggleY, zf + 0.0004]);
    b.bevel(blackPlastic(), 0.088 * k, 0.104 * k, 0.006, 0.002, [x, f.toggleY, zf + 0.0005]);
    b.box(darkSteel(), 0.034 * k, 0.07 * k, 0.0006, [x, f.toggleY, zf + 0.0038]);
    ls.add(b, toggleLabel(lw, lh), lw, lh, [label.x, label.y, zf]);
    for (const e of [-1, 1]) b.box(conduit(), 0.003, 0.05 * k, 0.02, [x + e * 0.024 * k, f.toggleY - 0.014 * k, zf + 0.0135]);
  }
}
/**
 * Covers the ON and OFF label when nobody knows the position: a gray handle alone says so only to a person
 * who has a known one beside it.
 */
const notKnownFlag = (w: number, h: number) =>
  printMaterial('switch-not-known', w, h, (g, W, H) => {
    g.fillStyle = UNKNOWN_FLAG.bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = UNKNOWN_FLAG.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // along the label, like the words ON and OFF of a switch: across it the letters would be half as large
    g.translate(W / 2, H / 2);
    g.rotate(-Math.PI / 2);
    fitText(g, NOT_KNOWN, 0, 0, H * 0.92, W * 0.7, 800);
  });
const flagPlane = new THREE.PlaneGeometry(1, 1);

/** Middle and size of the label beside the handle, in the frame of `drawSwitchBox`. */
export function throwLabelAt(s: SwitchSize, form: SwitchForm): { x: number; y: number; w: number; h: number } {
  const f = switchFace(s, form);
  if (form === 'toggle') {
    const w = 0.05 * f.toggle;
    return { x: TOGGLE_X * f.toggle - 0.046 * f.toggle - 0.004 - w / 2, y: f.toggleY, w, h: 0.13 * f.toggle };
  }
  const w = 0.026;
  const h = Math.min(0.15, s.H * 0.3);
  return { x: s.W / 2 - 0.02 - w / 2 - 0.004, y: Math.min(f.leverY, f.plateY - f.ph / 2 - 0.015 - h / 2), w, h };
}

/** The opening stands right of the middle, to leave room for its label. Metres at scale 1. */
const TOGGLE_X = 0.028;

/**
 * The moving handle. Same frame as `drawSwitchBox`. A breaker that has tripped rests between ON and OFF.
 * With `known` false the handle stands where it was last seen, in the flat gray of everything nobody knows,
 * and a flag NOT KNOWN covers the ON and OFF beside it.
 */
export function SwitchHandle({ s, form, closed, tripped = false, known = true }: { s: SwitchSize; form: SwitchForm; closed: boolean; tripped?: boolean; known?: boolean }) {
  const f = switchFace(s, form);
  const ref = useRef<THREE.Group>(null);
  const swing = form === 'lever' ? 1.02 : 0.62;
  useDamped(tripped && form === 'toggle' ? 0 : closed ? -swing : swing, 0.3, (a) => ref.current?.rotation.set(a, 0, 0));
  const L = f.leverL;
  const k = f.toggle;
  const parts =
    form === 'lever'
      ? built(`switch-lever|${L.toFixed(3)}|${known}`, (b) => {
          b.cyl(brushedSteel(), 0.011, 0.011, 0.012, 16, [0.012, 0, 0], [0, 0, Math.PI / 2]);
          b.bevel(darkSteel(), 0.007, 0.026, L * 0.62, 0.002, [0.012, 0, L * 0.29], undefined, true);
          b.bevel(known ? gripRed() : unknownLens(), 0.026, 0.034, L * 0.56, 0.009, [0.012, 0, L * 0.72], undefined, true);
          for (const i of [0, 1, 2, 3]) b.box(darkSteel(), 0.0264, 0.02, 0.0016, [0.012, 0, L * (0.56 + i * 0.09)]);
        })
      : built(`switch-toggle|${k.toFixed(3)}|${known}`, (b) => {
          b.bevel(known ? toggleGrey() : unknownLens(), 0.028 * k, 0.02 * k, 0.046 * k, 0.004, [0, 0, 0.026 * k], undefined, true);
          b.box(ansi61(), 0.02 * k, 0.003, 0.0008, [0, 0, 0.0493 * k]);
        });
  const label = throwLabelAt(s, form);
  return (
    <>
      <group ref={ref} position={form === 'lever' ? [f.sideX + 0.01, f.leverY, f.pivotZ] : [TOGGLE_X * k, f.toggleY, s.D / 2 - 0.004]}>
        <Parts parts={parts} />
      </group>
      {!known && <mesh geometry={flagPlane} material={notKnownFlag(label.w, label.h)} position={[label.x, label.y, s.D / 2 + 0.0035]} scale={[label.w, label.h, 1]} />}
    </>
  );
}
