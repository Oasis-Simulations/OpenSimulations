/** Molded case breaker seen through an opening in a door: case and legends are fixed, handle and flag are live. */
import * as THREE from 'three';
import type { SwitchPos } from '@openline3d/core';
import { blackPlastic, flagMaterial, once, type Batch, type V3 } from '@openline3d/scene-kit';
import { face, say } from './faces';
import { NOT_KNOWN, UNKNOWN_FLAG } from '../known';
import { Turn } from './Moving';
import type { Label } from '../sheet';

export interface BreakerSize {
  w: number;
  h: number;
}
/** Case face by frame: about 105 x 165 to 250 A, 140 x 255 to 600 A, 210 x 330 to 1600 A, 300 x 360 above. */
export function breakerSize(a: number | null): BreakerSize {
  const f = a ?? 400;
  return f <= 250 ? { w: 0.105, h: 0.165 } : f <= 600 ? { w: 0.14, h: 0.255 } : f <= 1600 ? { w: 0.21, h: 0.33 } : { w: 0.3, h: 0.36 };
}

const DEPTH = 0.018;
const slotOf = ({ w, h }: BreakerSize) => ({ w: Math.max(0.03, w * 0.26), h: h * 0.36, y: h * 0.06 });

/** Printed front of the case with the two handle positions. */
export function breakerFace(s: BreakerSize, amps: number | null): Label {
  return face(s.w - 0.006, s.h - 0.006, (g, W, H) => {
    const k = W / (s.w - 0.006);
    const o = slotOf(s);
    g.fillStyle = '#1b1e20';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#272b2e';
    g.fillRect(W * 0.08, H * 0.12, W * 0.84, H * 0.7);
    const cy = H / 2 - o.y * k;
    const top = cy - (o.h / 2) * k;
    const low = cy + (o.h / 2) * k;
    const px = Math.min(0.016, s.h * 0.055) * k;
    // legends stand clear of the frame round the handle
    const off = ((o.w / 2 + 0.006 + s.w * 0.42) / 2) * k;
    const room = (s.w * 0.42 - o.w / 2 - 0.008) * k;
    const x = W / 2 + off;
    say(g, 'I', x, top + px * 0.6, room, px * 1.25, '#ff5a4d', 800);
    say(g, 'ON', W / 2 - off, top + px * 0.6, room, px, '#eceeee', 800);
    say(g, 'O', x, low - px * 0.6, room, px * 1.25, '#4ccb7d', 800);
    say(g, 'OFF', W / 2 - off, low - px * 0.6, room, px, '#eceeee', 800);
    if (amps) say(g, `${amps.toLocaleString('en-US')} A`, W / 2, H * 0.9, W * 0.7, px * 1.15, '#eceeee', 800);
  });
}

export function breakerCase(b: Batch, s: BreakerSize, x: number, y: number, z: number) {
  const t = 0.014;
  // trim round the opening in the door
  for (const i of [-1, 1]) {
    b.box(blackPlastic(), t, s.h + 2 * t, 0.006, [x + i * (s.w / 2 + t / 2), y, z + 0.003]);
    b.box(blackPlastic(), s.w, t, 0.006, [x, y + i * (s.h / 2 + t / 2), z + 0.003]);
  }
  b.bevel(blackPlastic(), s.w - 0.002, s.h - 0.002, DEPTH, 0.004, [x, y, z + DEPTH / 2]);
  const o = slotOf(s);
  b.box(blackPlastic(), o.w + 0.012, o.h + 0.012, 0.004, [x, y + o.y, z + DEPTH + 0.0025]);
  b.plane(
    once('critical-slot', () => new THREE.MeshStandardMaterial({ color: '#050606', roughness: 1 })),
    o.w,
    o.h,
    [x, y + o.y, z + DEPTH + 0.0051],
  );
}
/** Where the printed front goes. */
export const facePos = (x: number, y: number, z: number): V3 => [x, y, z + DEPTH + 0.0004];

const lever = new THREE.BoxGeometry(1, 1, 1);
const grip = () => once('critical-grip', () => new THREE.MeshStandardMaterial({ color: '#dfe3e4', roughness: 0.45 }));
/** Handle of a breaker that the document does not name, so nothing can move it. */
export function fixedHandle(b: Batch, size: BreakerSize, [x, y, z]: V3, on: boolean) {
  const o = slotOf(size);
  b.push([x, y + o.y, z - 0.004], [on ? ANGLE.closed : ANGLE.open, 0, 0]);
  b.box(grip(), o.w * 0.72, o.h * 0.2, 0.05, [0, 0, 0.044]);
  b.pop();
}
/** Flag for the same breaker, for the label sheet of the unit. */
export const flagLabel = (on: boolean): Label =>
  face(0.075, 0.0275, (g, W, H) => {
    g.fillStyle = '#101112';
    g.fillRect(0, 0, W, H);
    g.fillStyle = on ? '#c4261d' : '#1f8a4c';
    g.fillRect(W * 0.03, H * 0.08, W * 0.94, H * 0.84);
    say(g, on ? 'I  CLOSED' : 'O  OPEN', W / 2, H * 0.53, W * 0.84, H * 0.62, '#ffffff', 800);
  });
const ANGLE: Record<SwitchPos, number> = { closed: -0.52, open: 0.52, tripped: 0.02, 'racked-out': 0.52 };

/** The flag beside a handle, by position. `known` false: the position is only the last one that a feed knew. */
export const positionFlag = (position: SwitchPos, known = true) =>
  !known
    ? flagMaterial(NOT_KNOWN, UNKNOWN_FLAG.bg, UNKNOWN_FLAG.fg)
    : position === 'closed'
      ? flagMaterial('I  CLOSED', '#c4261d')
      : position === 'tripped'
        ? flagMaterial('TRIPPED', '#e8701a', '#1a1208')
        : flagMaterial('O  OPEN', '#1f8a4c');

export function BreakerHandle({ size, at: [x, y, z], position, known = true }: { size: BreakerSize; at: V3; position: SwitchPos; known?: boolean }) {
  const o = slotOf(size);
  const flag = positionFlag(position, known);
  return (
    <>
      <Turn at={[x, y + o.y, z - 0.004]} axis="x" angle={ANGLE[position]}>
        <mesh geometry={lever} material={grip()} position={[0, 0, 0.044]} scale={[o.w * 0.72, o.h * 0.2, 0.05]} castShadow />
      </Turn>
      <mesh material={flag} position={[x, y - size.h / 2 - 0.034, z + 0.0015]}>
        <planeGeometry args={[0.075, 0.0275]} />
      </mesh>
    </>
  );
}
