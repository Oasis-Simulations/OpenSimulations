/**
 * Square wires around fixed obstacles, on a grid of 10. A wire may cross another at a right angle
 * and may share its path only with wires on the same terminal.
 */
import type { V2 } from '@openline3d/core';

export const GRID = 10;
type Box = readonly [number, number, number, number];

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const BEND = 5;
const CROSS = 4;
const SOFT = 60;

export interface Terminal {
  at: V2;
  /** 0 right, 1 down, 2 left, 3 up: the way out of the symbol */
  out: 0 | 1 | 2 | 3;
}

export class Maze {
  private readonly nx: number;
  private readonly ny: number;
  private readonly x0: number;
  private readonly y0: number;
  /** 1 symbol, 2 label */
  private readonly wall: Uint8Array;
  private readonly hor: Int32Array;
  private readonly ver: Int32Array;
  private readonly cost: Float64Array;
  private readonly from: Int32Array;
  private readonly stamp: Int32Array;
  private run = 0;

  constructor(area: Box) {
    this.x0 = Math.floor(area[0] / GRID) * GRID;
    this.y0 = Math.floor(area[1] / GRID) * GRID;
    this.nx = Math.ceil((area[0] + area[2] - this.x0) / GRID) + 1;
    this.ny = Math.ceil((area[1] + area[3] - this.y0) / GRID) + 1;
    const n = this.nx * this.ny;
    this.wall = new Uint8Array(n);
    this.hor = new Int32Array(n);
    this.ver = new Int32Array(n);
    this.cost = new Float64Array(n * 4);
    this.from = new Int32Array(n * 4);
    this.stamp = new Int32Array(n * 4);
  }

  block(b: Box, kind: 1 | 2, clear: number): void {
    const ax = Math.max(0, Math.ceil((b[0] - clear - this.x0) / GRID));
    const bx = Math.min(this.nx - 1, Math.floor((b[0] + b[2] + clear - this.x0) / GRID));
    const ay = Math.max(0, Math.ceil((b[1] - clear - this.y0) / GRID));
    const by = Math.min(this.ny - 1, Math.floor((b[1] + b[3] + clear - this.y0) / GRID));
    for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (this.wall[y * this.nx + x] !== 1) this.wall[y * this.nx + x] = kind;
  }

  /** The grid point just outside a terminal. */
  private step(t: Terminal): [number, number] {
    const f = (v: number, d: number, o: number) => (d === 0 ? Math.round((v - o) / GRID) : d > 0 ? Math.floor((v + 4 - o) / GRID) + 1 : Math.ceil((v - 4 - o) / GRID) - 1);
    return [f(t.at[0], DX[t.out]!, this.x0), f(t.at[1], DY[t.out]!, this.y0)];
  }
  /** Keep the way out of a terminal free for its own wire. */
  reserve(t: Terminal, net: number): void {
    const [x, y] = this.step(t);
    if (x < 0 || y < 0 || x >= this.nx || y >= this.ny) return;
    const i = y * this.nx + x;
    if (this.wall[i] === 2) this.wall[i] = 0;
    if (!this.hor[i]) this.hor[i] = net;
    if (!this.ver[i]) this.ver[i] = net;
  }

  /** `tight`: share a path with a foreign wire rather than give up. */
  route(a: Terminal, b: Terminal, net: number, tight = false): V2[] | null {
    const { nx, ny, hor, ver, wall, cost, from, stamp } = this;
    const [sx, sy] = this.step(a);
    const [tx, ty] = this.step(b);
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < nx && y < ny;
    if (!inside(sx, sy) || !inside(tx, ty)) return null;
    const goal = ty * nx + tx;
    const run = ++this.run;
    const heap = new Heap();
    const dist = (x: number, y: number) => Math.abs(x - tx) + Math.abs(y - ty);
    const s = (sy * nx + sx) * 4 + a.out;
    cost[s] = 0;
    from[s] = -1;
    stamp[s] = run;
    heap.push(dist(sx, sy), s);
    const enter = (b.out + 2) % 4;
    let end = -1;
    while (heap.size) {
      const [f, st] = heap.pop();
      const d = st & 3;
      const i = st >> 2;
      const x = i % nx;
      const y = (i - x) / nx;
      const g = cost[st]!;
      if (f > g + dist(x, y) + 1e-9) continue;
      if (i === goal) {
        // arriving across the terminal costs a bend, which was already paid on the turn
        if (d === enter || (d + 2) % 4 !== enter) {
          end = st;
          break;
        }
      }
      for (let k = 0; k < 4; k++) {
        if (k === (d + 2) % 4) continue;
        // a corner may not touch a foreign wire
        const touch = k !== d && ((hor[i] && hor[i] !== net) || (ver[i] && ver[i] !== net));
        if (touch && !tight) continue;
        const x2 = x + DX[k]!;
        const y2 = y + DY[k]!;
        if (!inside(x2, y2)) continue;
        const j = y2 * nx + x2;
        if (wall[j] === 1) continue;
        const along = k % 2 ? ver : hor;
        const other = k % 2 ? hor : ver;
        const lies = (along[j] && along[j] !== net) || (along[i] && along[i] !== net);
        if (lies && !tight) continue;
        let c = g + 1 + (k === d ? 0 : BEND) + (touch ? 30 : 0) + (lies ? 30 : 0);
        if (other[j] && other[j] !== net) c += CROSS;
        if (wall[j] === 2) c += SOFT;
        if (along[j] === net && along[i] === net) c -= 0.5;
        if (j === goal && k !== enter) c += BEND;
        const t = j * 4 + k;
        if (stamp[t] === run && cost[t]! <= c) continue;
        stamp[t] = run;
        cost[t] = c;
        from[t] = st;
        heap.push(c + dist(x2, y2), t);
      }
    }
    if (end < 0) return null;
    const pts: V2[] = [b.at];
    for (let st = end; st >= 0; st = from[st]!) {
      const i = st >> 2;
      pts.push([(i % nx) * GRID + this.x0, Math.floor(i / nx) * GRID + this.y0]);
    }
    pts.push(a.at);
    pts.reverse();
    this.mark(pts, net);
    return pts;
  }

  private mark(pts: V2[], net: number): void {
    for (let k = 1; k < pts.length; k++) {
      const [a, b] = [pts[k - 1]!, pts[k]!];
      const flat = a[1] === b[1];
      const n = Math.round((Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])) / GRID);
      for (let s = 0; s <= n; s++) {
        const f = n ? s / n : 0;
        const x = Math.round((a[0] + (b[0] - a[0]) * f - this.x0) / GRID);
        const y = Math.round((a[1] + (b[1] - a[1]) * f - this.y0) / GRID);
        if (x < 0 || y < 0 || x >= this.nx || y >= this.ny) continue;
        (flat ? this.hor : this.ver)[y * this.nx + x] = net;
      }
    }
    // corners belong to the wire in both directions
    for (let k = 1; k < pts.length - 1; k++) {
      const [a, b, c] = [pts[k - 1]!, pts[k]!, pts[k + 1]!];
      if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) continue;
      const i = Math.round((b[1] - this.y0) / GRID) * this.nx + Math.round((b[0] - this.x0) / GRID);
      this.hor[i] = net;
      this.ver[i] = net;
    }
  }
}

/** Binary heap of (priority, state); ties go to the lower state so runs repeat exactly. */
class Heap {
  private p: number[] = [];
  private v: number[] = [];
  get size(): number {
    return this.p.length;
  }
  private less(a: number, b: number): boolean {
    return this.p[a]! < this.p[b]! || (this.p[a] === this.p[b] && this.v[a]! < this.v[b]!);
  }
  private swap(a: number, b: number): void {
    [this.p[a], this.p[b]] = [this.p[b]!, this.p[a]!];
    [this.v[a], this.v[b]] = [this.v[b]!, this.v[a]!];
  }
  push(p: number, v: number): void {
    let i = this.p.push(p) - 1;
    this.v.push(v);
    while (i > 0) {
      const u = (i - 1) >> 1;
      if (!this.less(i, u)) break;
      this.swap(i, u);
      i = u;
    }
  }
  pop(): [number, number] {
    const out: [number, number] = [this.p[0]!, this.v[0]!];
    const p = this.p.pop()!;
    const v = this.v.pop()!;
    if (this.p.length) {
      this.p[0] = p;
      this.v[0] = v;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.p.length && this.less(l, m)) m = l;
        if (r < this.p.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return out;
  }
}
