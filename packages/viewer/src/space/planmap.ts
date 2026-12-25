/**
 * Light worked out once for the floor plan and looked up by the floor and wall shaders. It gives
 * a room what a real-time light cannot do cheaply: pools under the strip lights, soft contact
 * shade along cabinets and walls, and strip lights mirrored in a sealed floor.
 *
 * RGBA, 8 bits: light level (1.0 at 170), open share of the sky above the floor, strip light mask,
 * height of what stands there (0 to 5 m).
 */
import type { Fixture } from './fixtures';
import { standing, type Space } from './space';

export interface PlanMap {
  width: number;
  height: number;
  /** metres per texel */
  cell: number;
  x0: number;
  z0: number;
  data: Uint8Array;
}
export const LIGHT_ONE = 170;
export const MAX_H = 5;

export function bakePlan(space: Space, fixtures: readonly Fixture[], maxTexels = 1280): PlanMap {
  const b = space.bounds;
  const pad = 3;
  const w = b.x1 - b.x0 + pad * 2;
  const h = b.z1 - b.z0 + pad * 2;
  const cell = Math.max(0.045, Math.max(w, h) / maxTexels);
  const W = Math.ceil(w / cell);
  const H = Math.ceil(h / cell);
  const [x0, z0] = [b.x0 - pad, b.z0 - pad];
  const solid = new Float32Array(W * H);
  const tall = new Float32Array(W * H);
  const strip = new Float32Array(W * H);
  const fill = (g: Float32Array, ax: number, az: number, bx: number, bz: number, v: number) => {
    const i0 = Math.max(0, Math.round((ax - x0) / cell));
    const i1 = Math.min(W, Math.max(i0 + 1, Math.round((bx - x0) / cell)));
    const k0 = Math.max(0, Math.round((az - z0) / cell));
    const k1 = Math.min(H, Math.max(k0 + 1, Math.round((bz - z0) / cell)));
    for (let k = k0; k < k1; k++) for (let i = i0; i < i1; i++) g[k * W + i] = Math.max(g[k * W + i]!, v);
  };
  const up = new Set(space.roofs.map((r) => r.room.id));
  for (const u of space.plan.units) {
    if (up.has(u.room)) continue;
    const f = standing(u);
    const body = u.parts.find((p) => p.part === 'body');
    const bottom = body ? body.center[1] - body.size[1] / 2 : 0;
    // a cabinet that hangs on the wall shades the floor less than one that stands on it
    fill(solid, f.x0, f.z0, f.x1, f.z1, bottom > 0.3 ? 0.35 : 1);
    if (bottom <= 0.3) fill(tall, f.x0, f.z0, f.x1, f.z1, Math.min(MAX_H, u.size[1]));
  }
  for (const q of space.walls) {
    let from = q.a0;
    const add = (a0: number, a1: number) => {
      const t = q.t / 2;
      const [ax, az, bx, bz] = q.axis === 'x' ? [a0, q.c - t, a1, q.c + t] : [q.c - t, a0, q.c + t, a1];
      fill(solid, ax, az, bx, bz, 0.8);
      fill(tall, ax, az, bx, bz, MAX_H);
    };
    for (const o of q.openings) {
      add(from, o.at - o.w / 2);
      from = o.at + o.w / 2;
    }
    add(from, q.a1);
  }
  for (const f of fixtures) {
    const [hx, hz] = f.axis === 'x' ? [f.len / 2, 0.06] : [0.06, f.len / 2];
    fill(strip, f.x - hx, f.z - hz, f.x + hx, f.z + hz, 1);
  }
  const near = blur(solid, W, H, Math.round(0.07 / cell));
  const wide = blur(solid, W, H, Math.round(0.34 / cell));
  const light = lightLevel(space, fixtures, x0, z0, w, h);

  const data = new Uint8Array(W * H * 4);
  for (let k = 0; k < H; k++)
    for (let i = 0; i < W; i++) {
      const n = k * W + i;
      const shade = Math.min(1, 0.5 * near[n]! + 0.62 * wide[n]!);
      data[n * 4] = Math.min(255, Math.round(light((i + 0.5) * cell, (k + 0.5) * cell) * LIGHT_ONE));
      data[n * 4 + 1] = Math.round(255 * (1 - shade));
      data[n * 4 + 2] = Math.round(255 * strip[n]!);
      data[n * 4 + 3] = Math.round((255 * tall[n]!) / MAX_H);
    }
  return { width: W, height: H, cell, x0, z0, data };
}

/** Three running box blurs: close to a Gaussian, and the cost does not grow with the radius. */
export function blur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  if (r < 1) return src;
  let a = src;
  for (let pass = 0; pass < 3; pass++) {
    const t = new Float32Array(W * H);
    const o = new Float32Array(W * H);
    const n = 2 * r + 1;
    for (let k = 0; k < H; k++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[k * W + Math.min(W - 1, Math.max(0, i))]!;
      for (let i = 0; i < W; i++) {
        t[k * W + i] = s / n;
        s += a[k * W + Math.min(W - 1, i + r + 1)]! - a[k * W + Math.max(0, i - r)]!;
      }
    }
    for (let i = 0; i < W; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += t[Math.min(H - 1, Math.max(0, k)) * W + i]!;
      for (let k = 0; k < H; k++) {
        o[k * W + i] = s / n;
        s += t[Math.min(H - 1, k + r + 1) * W + i]! - t[Math.max(0, k - r) * W + i]!;
      }
    }
    a = o;
  }
  return a;
}

/** Light on the floor from the strips of the same room, 1.0 on average, on a coarse grid. */
function lightLevel(space: Space, fixtures: readonly Fixture[], x0: number, z0: number, w: number, h: number): (x: number, z: number) => number {
  const g = 0.3;
  const W = Math.ceil(w / g) + 1;
  const H = Math.ceil(h / g) + 1;
  const e = new Float32Array(W * H).fill(1);
  for (const r of space.plan.rooms) {
    if (r.outdoor) continue;
    const mine = fixtures.filter((f) => f.room === r.id);
    if (!mine.length) continue;
    // the grid runs one cell past the room, so the value at the wall is not mixed with outdoors
    const i0 = Math.max(0, Math.floor((r.rect[0] - x0) / g));
    const i1 = Math.min(W - 1, Math.ceil((r.rect[2] - x0) / g));
    const k0 = Math.max(0, Math.floor((r.rect[1] - z0) / g));
    const k1 = Math.min(H - 1, Math.ceil((r.rect[3] - z0) / g));
    let sum = 0;
    const cells: [number, number][] = [];
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) {
        const x = x0 + i * g;
        const z = z0 + k * g;
        let s = 0;
        for (const f of mine) {
          const up = f.y - r.floorY;
          for (const o of [-1, 0, 1]) {
            const dx = x - f.x - (f.axis === 'x' ? (o * f.len) / 3 : 0);
            const dz = z - f.z - (f.axis === 'z' ? (o * f.len) / 3 : 0);
            const q = dx * dx + dz * dz + up * up;
            s += (up * up) / (q * q);
          }
        }
        cells.push([k * W + i, s]);
        sum += s;
      }
    const mean = sum / cells.length;
    // light that has bounced off the walls and the ceiling evens a third of it out
    for (const [n, s] of cells) e[n] = 0.38 + 0.62 * Math.min(1.7, s / mean);
  }
  return (x, z) => {
    const fx = Math.min(W - 1.001, x / g);
    const fz = Math.min(H - 1.001, z / g);
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const u = fx - i;
    const v = fz - k;
    const n = k * W + i;
    return (e[n]! * (1 - u) + e[n + 1]! * u) * (1 - v) + (e[n + W]! * (1 - u) + e[n + W + 1]! * u) * v;
  };
}
