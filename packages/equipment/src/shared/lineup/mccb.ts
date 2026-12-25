/**
 * Molded case circuit breakers seen through the cover of a panel: the case, the toggle, the
 * marks beside it, a trip unit on the larger frames. Drawn round the middle, z = 0 on the cover.
 */
import { blackPlastic, brushedSteel, darkSteel, once, type Batch, type V3 } from '@openline3d/scene-kit';
import type { NodeInfo } from '@openline3d/core';
import * as THREE from 'three';
import { deviceRating } from './arrange';
import type { Live } from './live';
import { BRANCH_L, branchH, caseFor } from './mounting';
import { plate, print } from './prints';
import { flagOf } from './readings';
import type { Sheet } from './sheet';

const Z: V3 = [Math.PI / 2, 0, 0];
const caseMat = () => once('lineup-mccb-case', () => new THREE.MeshStandardMaterial({ color: '#25282b', roughness: 0.58, metalness: 0, envMapIntensity: 0.6 }));
const raised = () => once('lineup-mccb-raised', () => new THREE.MeshStandardMaterial({ color: '#33373b', roughness: 0.5, metalness: 0, envMapIntensity: 0.6 }));
const toggle = () => once('lineup-mccb-toggle', () => new THREE.MeshStandardMaterial({ color: '#5a6066', roughness: 0.45, metalness: 0, envMapIntensity: 0.7 }));

/** `flat`: the toggle moves sideways, on at the left, or at the right with `flip`. Upright: on at the top. */
export interface MccbShape {
  frame: number;
  flat: boolean;
  flip?: boolean;
}
const frameOf = ({ frame, flat, flip }: MccbShape) => {
  const { l, w } = caseFor(frame);
  return {
    l,
    w,
    at: (u: number, v: number, z: number): V3 => (flat ? [flip ? u : -u, v, z] : [v, u, z]),
    size: (du: number, dv: number): [number, number] => (flat ? [du, dv] : [dv, du]),
  };
};

/** The fixed part. `screen` is the tile of its display, when it has one. */
export function mccbCase(b: Batch, s: MccbShape, tags: Sheet, n: NodeInfo, screens: Sheet, screen: string | null) {
  const { l, w, at, size } = frameOf(s);
  const [cw, ch] = size(l, w);
  b.plane(blackPlastic(), cw + 0.008, ch + 0.008, [0, 0, 0.001]);
  b.bevel(caseMat(), cw, ch, 0.03, 0.004, [0, 0, 0.009], undefined, true);
  const top = 0.024;
  // the raised middle with the slot of the toggle
  const [ew, eh] = size(l * 0.42, w * 0.86);
  b.bevel(raised(), ew, eh, 0.01, 0.003, at(0, 0, top + 0.004));
  const face = top + 0.009;
  const [sw, sh] = size(l * 0.26, w * 0.24);
  b.box(darkSteel(), sw, sh, 0.001, at(0, -w * 0.08, face + 0.0006));
  const k = Math.min(0.034, w * 0.25);
  if (s.flat) {
    print(b, 'mc-on', at(l * 0.12, -w * 0.31, face + 0.001), k);
    print(b, 'mc-off', at(-l * 0.12, -w * 0.31, face + 0.001), k);
  } else {
    print(b, 'mc-on', at(l * 0.09, w * 0.24, face + 0.001), k);
    print(b, 'mc-off', at(-l * 0.09, w * 0.24, face + 0.001), k);
  }
  for (const su of [-1, 1]) for (const sv of [-1, 1]) b.cyl(brushedSteel(), 0.0042, 0.0046, 0.002, 10, at(su * (l / 2 - 0.011), sv * (w / 2 - 0.011), top + 0.001), Z);
  // rating label at the line end
  const [rw, rh] = s.flat ? [l * 0.2, w * 0.42] : [w * 0.62, l * 0.13];
  const key = `mccb|${n.node.id}`;
  const poles = n.node.rating?.poles;
  tags.tile(
    key,
    rw,
    rh,
    plate([deviceRating(n.node) || 'BREAKER', [n.vLine ? `${Math.round(n.vLine)} V` : '', poles ? `${poles} P` : ''].filter(Boolean).join('  ')], { bg: '#d5d8d9', first: 0.58 }),
  );
  tags.lay(b, key, rw, rh, at(l * (s.flat ? 0.355 : 0.36), 0, top + 0.001));
  // trip unit at the load end
  const [tw, th] = size(l * 0.24, w * 0.86);
  const c = at(-l * 0.355, 0, top + 0.003);
  if (screen) {
    b.bevel(raised(), tw, th, 0.008, 0.002, c);
    const lw = s.flat ? tw * 0.86 : tw * 0.5;
    const lh = lw * 0.57;
    const lx = s.flat ? c[0] : c[0] - tw * 0.2;
    const ly = s.flat ? c[1] + th / 2 - lh / 2 - 0.007 : c[1];
    screens.lay(b, screen, lw, lh, [lx, ly, top + 0.0082]);
    for (let i = 0; i < 3; i++) {
      const p: V3 = s.flat ? [c[0] + (i - 1) * tw * 0.29, c[1] - th * 0.14, top + 0.0085] : [c[0] + tw * (0.17 + i * 0.13), c[1] + th * 0.12, top + 0.0085];
      b.cyl(brushedSteel(), 0.0052, 0.0058, 0.003, 14, p, Z);
      b.box(darkSteel(), 0.0015, 0.008, 0.001, [p[0], p[1], p[2] + 0.0018], [0, 0, 0.7 - i * 0.6]);
    }
    const bx = s.flat ? c[0] : c[0] + tw * 0.3;
    const by = s.flat ? c[1] - th * 0.34 : c[1] - th * 0.22;
    b.cyl(brushedSteel(), 0.004, 0.0044, 0.004, 12, [bx, by + 0.004, top + 0.009], Z);
    print(b, 'mc-trip', [bx, by - 0.006, top + 0.0078], Math.min(0.04, tw * 0.6));
  } else {
    b.cyl(raised(), 0.012, 0.013, 0.005, 20, [c[0], c[1] + w * 0.1, top + 0.002], Z);
    b.box(brushedSteel(), 0.002, 0.016, 0.0015, [c[0], c[1] + w * 0.1, top + 0.0052], [0, 0, 0.5]);
    print(b, 'mc-trip', [c[0], c[1] - w * 0.2, top + 0.001], 0.034);
  }
}

/** The toggle and the state flag. */
export function mccbLive(b: Batch, l: Live, s: MccbShape) {
  const { l: len, w, at, size } = frameOf(s);
  const face = 0.033;
  const u = (l.on - 0.5) * len * 0.18;
  const big = s.frame > 600 ? 1.5 : s.frame > 250 ? 1.2 : 1;
  const [hw, hh] = size(0.013 * big, w * 0.2);
  const reach = 0.026 * big;
  b.bevel(toggle(), hw, hh, reach, 0.003, at(u, -w * 0.08, face + reach / 2 - 0.002), undefined, true);
  const name = flagOf(l);
  const fw = Math.min(0.066, s.flat ? len * 0.32 : w * 0.42);
  const f: V3 = s.flat ? at(0, w * 0.27, face) : at(len * 0.165, 0, face);
  b.bevel(blackPlastic(), fw + 0.006, fw / 3 + 0.006, 0.003, 0.001, [f[0], f[1], f[2] + 0.0012]);
  print(b, name, [f[0], f[1], f[2] + 0.0036], fw);
}

// ------------------------------------------------------------------ branch breaker of a lighting panel

/** `inner` is the side of the bus: 1 when it is at the right of the breaker. The toggle is on toward the bus. */
export function branchCase(b: Batch, poles: number, inner: 1 | -1, tags: Sheet, n: NodeInfo) {
  const h = branchH(poles) - 0.0012;
  b.bevel(caseMat(), BRANCH_L, h, 0.022, 0.002, [0, 0, 0.008], undefined, true);
  b.box(darkSteel(), 0.03, 0.0125, 0.0008, [inner * 0.014, 0, 0.0195]);
  const a = n.node.rating?.a;
  if (!a) return;
  const key = `branch|${a}`;
  tags.tile(key, 0.014, 0.011, plate([String(a)], { bg: '#25282b', fg: '#ffffff' }));
  tags.lay(b, key, 0.014, 0.011, [inner * 0.039, 0, 0.0202]);
}
export function branchLive(b: Batch, l: Live, inner: 1 | -1) {
  b.bevel(toggle(), 0.008, 0.0105, 0.016, 0.002, [inner * (0.014 + (l.on - 0.5) * 0.018), 0, 0.026]);
  const name = flagOf(l);
  print(b, name, [inner * -0.0235, 0, 0.0204], 0.036);
}
