/**
 * Faces of the breakers. The fixed part goes into the static batch, the rest is drawn from the
 * live state. Every function draws round the middle of the face, with z = 0 on the door.
 */
import { bezelMaterial, blackPlastic, brushedSteel, buttonGreen, buttonRed, chrome, darkSteel, lampMaterial, once, type Batch } from '@openline3d/scene-kit';
import type { NodeInfo } from '@openline3d/core';
import * as THREE from 'three';
import type { Live } from './live';
import { deviceRating } from './arrange';
import { ACB, plate, print, printRound, relayLed } from './prints';
import { unknownLens } from '../known';
import { lampsLit } from './readings';
import type { Sheet } from './sheet';

const body = () => once('lineup-breaker-body', () => new THREE.MeshStandardMaterial({ color: '#474d52', roughness: 0.52, metalness: 0.08, envMapIntensity: 0.7 }));
const chassis = () => once('lineup-breaker-chassis', () => new THREE.MeshStandardMaterial({ color: '#565c61', roughness: 0.5, metalness: 0.45, envMapIntensity: 0.7 }));
const Z: [number, number, number] = [Math.PI / 2, 0, 0];

/** How far a withdrawn breaker stands out with its door closed. Typical: the stroke differs by maker. */
export const WITHDRAWN = 0.11;
/** Rest position of the face, in front of the door. */
const REST = 0.012;

const RED = '#ff1608';
const GREEN = '#00d650';

/** Red for closed and green for open, lit only while the device has control power. `battery`: the lineup has a station battery. */
export function lamps(b: Batch, l: Live | undefined, x: number, y: number, z: number, pitch = 0.034, battery = false) {
  const lit = lampsLit(l, battery);
  const lens = (dx: number, color: string, on: boolean) => {
    b.cyl(lit === 'unknown' ? unknownLens() : lampMaterial(color, on, 1.05), 0.0075, 0.0085, 0.009, 16, [x + dx, y, z + 0.0085], Z);
  };
  lens(-pitch / 2, RED, lit === 'closed');
  lens(pitch / 2, GREEN, lit === 'open' || lit === 'tripped');
}
/** Target lamps of a relay on a station battery: always healthy, trip after a trip. */
export function relayLamps(b: Batch, l: Live) {
  const lens = (i: number, color: string, lit: boolean) => {
    const [x, y] = relayLed(i);
    b.cyl(lampMaterial(color, lit, 1.05), 0.003, 0.0034, 0.002, 12, [x, y, 0.0245], Z);
  };
  lens(0, GREEN, true);
  lens(1, RED, l.known && l.pos === 'tripped');
}
/** One lamp that tells the position by its colour, for a diagram. */
export function stateLamp(b: Batch, l: Live, r: number) {
  const lit = lampsLit(l);
  b.cyl(lit === 'unknown' ? unknownLens() : lampMaterial(l.pos === 'closed' ? RED : GREEN, lit !== null, 1.05), r * 0.86, r, 0.004, 18, [0, 0, 0.0052], Z);
}
/** The bezels and legends of a pair of lamps. */
export function lampBezels(b: Batch, x: number, y: number, z: number, pitch = 0.034, legend = true) {
  for (const s of [-1, 1]) b.cyl(darkSteel(), 0.0115, 0.0125, 0.005, 20, [x + (s * pitch) / 2, y, z + 0.0025], Z);
  if (!legend) return;
  print(b, 'lamp-closed', [x - pitch / 2, y - 0.019, z + 0.001], pitch - 0.003);
  print(b, 'lamp-open', [x + pitch / 2, y - 0.019, z + 0.001], pitch - 0.003);
}

// ------------------------------------------------------------------ drawout power circuit breaker

/** Bezel round the opening in the door, and the dark cell behind it. */
export function acbBezel(b: Batch) {
  const { bw, bh, w, h } = ACB;
  const tx = (bw - w) / 2;
  const ty = (bh - h) / 2;
  const m = bezelMaterial();
  const d = 0.012;
  for (const s of [-1, 1]) {
    b.bevel(m, bw, ty, d, 0.004, [0, s * (bh / 2 - ty / 2), d / 2]);
    b.bevel(m, tx, h, d, 0.003, [s * (bw / 2 - tx / 2), 0, d / 2]);
  }
  b.plane(blackPlastic(), w, h, [0, 0, 0.0012]);
}

/** Rating plate on the face of the breaker. Returns the key of its tile. */
export function ratingTile(tags: Sheet, n: NodeInfo): string {
  const { rating } = n.node;
  const key = `rate|${n.node.id}`;
  const second = [n.vLine ? `${Math.round(n.vLine)} V` : '', rating?.poles ? `${rating.poles} POLE` : ''].filter(Boolean).join('  ');
  tags.tile(key, ACB.rating.w, ACB.rating.h, plate([deviceRating(n.node) || 'POWER CIRCUIT BREAKER', second], { bg: '#d5d8d9', first: 0.6 }));
  return key;
}

/** Everything on a drawout breaker that can move with it. `rating` is the tile with its rating plate, `screen` its display. */
export function acb(b: Batch, l: Live, tags: Sheet, rating: string, screens: Sheet, screen: string, drawout = true) {
  const out = drawout ? l.out * WITHDRAWN : 0;
  b.push([0, 0, REST + out]);
  const m = body();
  b.bevel(m, ACB.w - 0.006, ACB.h - 0.006, 0.02, 0.005, [0, 0, -0.01], undefined, true);
  if (out > 0.002) {
    // the breaker behind its face, seen once it is drawn out
    b.box(chassis(), ACB.w - 0.03, ACB.h - 0.03, out, [0, 0, -0.02 - out / 2], undefined, true);
    for (const s of [-1, 1]) {
      b.box(brushedSteel(), 0.008, 0.022, out, [s * (ACB.w / 2 - 0.012), -ACB.h / 2 + 0.05, -0.02 - out / 2]);
      for (let k = 0; k < 4; k++) b.box(darkSteel(), 0.003, 0.05, out * 0.6, [s * (ACB.w / 2 - 0.0145), 0.12 - k * 0.062, -0.02 - out / 2]);
    }
  }
  print(b, drawout ? 'acb-face' : 'acb-fixed', [0, 0, 0.001], ACB.w - 0.008);
  // trip unit
  const u = ACB.unit;
  b.bevel(m, u.w + 0.004, u.h + 0.004, 0.012, 0.003, [u.x, u.y, 0.006]);
  print(b, 'trip-face', [u.x, u.y, 0.0131], u.w);
  screens.lay(b, screen, 0.074, 0.042, [u.x, u.y + u.h / 2 - 0.0385, 0.0142]);
  tags.lay(b, rating, ACB.rating.w, ACB.rating.h, [ACB.rating.x, ACB.rating.y, 0.0022]);
  // flags sit in windows with a raised frame
  const window_ = (x: number, y: number, w: number, name: Parameters<typeof print>[1]) => {
    const f = 0.003;
    for (const s of [-1, 1]) {
      b.box(blackPlastic(), w + 2 * f, f, 0.005, [x, y + s * (0.011 + f / 2), 0.0025]);
      b.box(blackPlastic(), f, 0.022, 0.005, [x + s * (w / 2 + f / 2), y, 0.0025]);
    }
    print(b, name, [x, y, 0.0022], w);
  };
  const contacts = !l.known ? 'not-known' : l.on > 0.75 ? 'closed' : 'open';
  window_(...ACB.contacts, 0.066, contacts);
  window_(...ACB.spring, 0.066, !l.known ? 'not-known' : l.pos === 'racked-out' ? 'discharged' : 'charged');
  window_(...ACB.trip, 0.066, l.known && l.pos === 'tripped' ? 'tripped' : 'no-trip');
  if (drawout) window_(...ACB.position, 0.088, !l.known ? 'not-known' : l.out > 0.5 ? 'disconnected' : 'connected');
  else if (l.known && l.pos === 'racked-out') window_(...ACB.position, 0.066, 'racked-out');
  // push buttons
  for (const [at, mat, face] of [
    [ACB.open, buttonGreen(), 'btn-o'],
    [ACB.close, buttonRed(), 'btn-i'],
  ] as const) {
    b.cyl(blackPlastic(), 0.0205, 0.022, 0.004, 28, [at[0], at[1], 0.002], Z);
    b.cyl(mat, 0.0165, 0.017, 0.007, 28, [at[0], at[1], 0.0065], Z);
    printRound(b, face, 0.0158, [at[0], at[1], 0.0111]);
  }
  // charging handle, folded into its recess
  const [hx, hy] = ACB.handle;
  b.bevel(blackPlastic(), 0.152, 0.03, 0.004, 0.0018, [hx, hy, 0.002]);
  b.bevel(m, 0.142, 0.02, 0.016, 0.005, [hx, hy, 0.0115]);
  b.bevel(blackPlastic(), 0.052, 0.022, 0.02, 0.005, [hx + 0.046, hy, 0.0125]);
  // racking port with its shutter, and the padlock tab, both of the steel of the unit: one finish, one draw call
  if (drawout) {
    const [rx, ry] = ACB.rack;
    b.cyl(brushedSteel(), 0.011, 0.012, 0.004, 24, [rx, ry, 0.002], Z);
    b.cyl(blackPlastic(), 0.0068, 0.0068, 0.0015, 6, [rx, ry, 0.0046], Z);
  }
  b.box(brushedSteel(), 0.004, 0.018, 0.014, [ACB.hasp[0], ACB.hasp[1] - 0.022, 0.007]);
  b.pop();
}

// ------------------------------------------------------------------ medium-voltage breaker behind its door

/** Clear polycarbonate: almost nothing but its reflection. */
const pane = () =>
  once('lineup-pane', () => new THREE.MeshStandardMaterial({ color: '#dfe7ea', roughness: 0.06, transparent: true, opacity: 0.1, envMapIntensity: 1.5, depthWrite: false }));

/** The window in the door, and beside it the port for the racking tool. */
export const MV_VIEW = { w: 0.31, h: 0.15, rack: 0.25 } as const;
const flagAt = [-0.1, 0, 0.1] as const;

export function mvWindow(b: Batch) {
  const { w, h, rack } = MV_VIEW;
  const f = 0.014;
  for (const s of [-1, 1]) {
    b.bevel(bezelMaterial(), w + 2 * f, f, 0.012, 0.003, [0, s * (h / 2 + f / 2), 0.006]);
    b.bevel(bezelMaterial(), f, h, 0.012, 0.003, [s * (w / 2 + f / 2), 0, 0.006]);
  }
  b.plane(body(), w, h, [0, 0, 0.0014]);
  b.plane(pane(), w, h, [0, 0, 0.0085]);
  b.bevel(brushedSteel(), 0.066, 0.066, 0.004, 0.0015, [rack, 0, 0.002]);
  b.cyl(blackPlastic(), 0.017, 0.018, 0.006, 24, [rack, 0, 0.007], Z);
  b.cyl(darkSteel(), 0.0095, 0.0095, 0.001, 6, [rack, 0, 0.0106], Z);
  // tab for a padlock across the port
  b.box(chrome(), 0.004, 0.024, 0.02, [rack + 0.026, 0, 0.012]);
}
/** The flags of the breaker seen through the window. */
export function mvFlags(b: Batch, l: Live) {
  const names = l.known
    ? ([l.on > 0.75 ? 'closed' : 'open', l.pos === 'racked-out' ? 'discharged' : 'charged', l.out > 0.5 ? 'disconnected' : 'connected'] as const)
    : (['not-known', 'not-known', 'not-known'] as const);
  names.forEach((n, i) => {
    b.box(blackPlastic(), 0.094, 0.034, 0.0015, [flagAt[i]!, -0.012, 0.0026]);
    print(b, n, [flagAt[i]!, -0.012, 0.0044], 0.086);
  });
  if (l.known && l.pos === 'tripped') print(b, 'tripped', [0, -0.052, 0.003], 0.075);
}
export const MV_FLAGS = [
  ['CONTACTS', flagAt[0]],
  ['CLOSING SPRING', flagAt[1]],
  ['POSITION', flagAt[2]],
] as const;
