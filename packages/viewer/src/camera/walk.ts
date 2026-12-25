/** Walking: pure motion and collision, in metres and radians. */
import type { Box2 } from '../space/space';

export interface WalkInput {
  forward: number;
  right: number;
}
export const EYE = 1.65;
export const RADIUS = 0.24;
/** A person walks up to equipment as far as it can still be looked at: nearer, a door fills the whole lens. */
export const FACE = 0.55;
export const SPEED = 1.7;
export const HURRY = 3.8;
const STEP = 0.06;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Ease into and out of a walk; the distance is exact, so it feels the same at 30 and at 144 Hz. */
export function walkMotion(v: { x: number; z: number }, input: WalkInput, yaw: number, dt: number, speed = SPEED) {
  const l = Math.max(1, Math.hypot(input.forward, input.right));
  const f = input.forward / l;
  const r = input.right / l;
  const wx = (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed;
  const wz = (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed;
  const s = clamp(dt, 0, 0.1);
  const rate = f || r ? 12 : 16;
  const decay = Math.exp(-rate * s);
  const k = (1 - decay) / rate;
  return { x: wx + (v.x - wx) * decay, z: wz + (v.z - wz) * decay, dx: wx * s + (v.x - wx) * k, dz: wz * s + (v.z - wz) * k };
}

export function isFree(x: number, z: number, blockers: readonly Box2[], radius = RADIUS): boolean {
  for (const b of blockers) if (x > b.x0 - radius && x < b.x1 + radius && z > b.z0 - radius && z < b.z1 + radius) return false;
  return true;
}

/**
 * Does a step along one axis go up to the face of a unit nearer than `FACE`? Only the way towards it is
 * shut, so nobody sticks, and a narrow way between two cabinets stays open.
 */
function atFace(x: number, z: number, nx: number, nz: number, blockers: readonly Box2[], radius: number): boolean {
  return blockers.some((b) => {
    if (b.unit === undefined) return false;
    const [from, to, lo, hi, side, s0, s1] = nx !== x ? [x, nx, b.x0, b.x1, z, b.z0, b.z1] : [z, nz, b.z0, b.z1, x, b.x0, b.x1];
    if (side <= s0 - radius || side >= s1 + radius) return false;
    return to > from ? to > lo - FACE && to < hi : to < hi + FACE && to > lo;
  });
}

/** Small steps, one axis at a time: no tunnelling, and a walker slides along a wall. */
export function moveWithin(x: number, z: number, dx: number, dz: number, bounds: Box2, blockers: readonly Box2[], radius = RADIUS): { x: number; z: number } {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
  let px = clamp(x, bounds.x0, bounds.x1);
  let pz = clamp(z, bounds.z0, bounds.z1);
  for (let i = 0; i < steps; i++) {
    const nx = clamp(px + dx / steps, bounds.x0, bounds.x1);
    if (isFree(nx, pz, blockers, radius) && !atFace(px, pz, nx, pz, blockers, radius)) px = nx;
    const nz = clamp(pz + dz / steps, bounds.z0, bounds.z1);
    if (isFree(px, nz, blockers, radius) && !atFace(px, pz, px, nz, blockers, radius)) pz = nz;
  }
  return { x: px, z: pz };
}

/** Nearest place a person can stand, searched outward in rings. */
export function freeSpot(x: number, z: number, blockers: readonly Box2[], radius = RADIUS): { x: number; z: number } {
  if (isFree(x, z, blockers, radius)) return { x, z };
  for (let r = 0.2; r < 9; r += 0.2)
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isFree(px, pz, blockers, radius)) return { x: px, z: pz };
    }
  return { x, z };
}
