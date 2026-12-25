import * as T from 'three';

/** A box with a small edge break: 24 vertices, 44 triangles. Each face keeps its own normal and the
 * edge strips blend between them, so the edge catches light like a rounded one. three's
 * RoundedBoxGeometry costs about 300 triangles, and at these radii nobody can see the difference. */
export function bevelBox(w: number, h: number, d: number, r: number) {
  const half = [w / 2, h / 2, d / 2],
    inner = [w / 2 - r, h / 2 - r, d / 2 - r],
    pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  const at = new Map<string, number>();
  // Face vertex on axis `a` (sign s) at corner signs (sb,sc) of the two other axes.
  const vertex = (a: number, s: number, sb: number, sc: number) => {
    const k = `${a}${s}${sb}${sc}`;
    const hit = at.get(k);
    if (hit !== undefined) return hit;
    const b = (a + 1) % 3,
      c = (a + 2) % 3,
      p = [0, 0, 0],
      n = [0, 0, 0];
    p[a] = s * half[a]!;
    p[b] = sb * inner[b]!;
    p[c] = sc * inner[c]!;
    n[a] = s;
    pos.push(...p);
    nor.push(...n);
    uv.push(p[b]! / (2 * half[b]!) + 0.5, p[c]! / (2 * half[c]!) + 0.5);
    at.set(k, pos.length / 3 - 1);
    return pos.length / 3 - 1;
  };
  const tri = (i: number, j: number, k: number) => {
    // Wind outward: the box is centred on the origin, so the face normal must
    // point away from it.
    const p = (n: number) => [pos[n * 3]!, pos[n * 3 + 1]!, pos[n * 3 + 2]!];
    const A = p(i),
      B = p(j),
      C = p(k);
    const u = [B[0]! - A[0]!, B[1]! - A[1]!, B[2]! - A[2]!],
      v = [C[0]! - A[0]!, C[1]! - A[1]!, C[2]! - A[2]!];
    const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const m = [(A[0]! + B[0]! + C[0]!) / 3, (A[1]! + B[1]! + C[1]!) / 3, (A[2]! + B[2]! + C[2]!) / 3];
    if (n[0]! * m[0]! + n[1]! * m[1]! + n[2]! * m[2]! < 0) index.push(i, k, j);
    else index.push(i, j, k);
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  const S = [-1, 1];
  for (let a = 0; a < 3; a++) for (const s of S) quad(vertex(a, s, -1, -1), vertex(a, s, 1, -1), vertex(a, s, 1, 1), vertex(a, s, -1, 1));
  // Edge strips between the face on axis a and the face on axis b=a+1; the
  // edge runs along axis a+2. Face vertices take signs in (axis+1, axis+2) order.
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    for (const sa of S) for (const sb of S) quad(vertex(a, sa, sb, -1), vertex(a, sa, sb, 1), vertex(b, sb, 1, sa), vertex(b, sb, -1, sa));
  }
  // Corner triangles.
  for (const sx of S)
    for (const sy of S)
      for (const sz of S) {
        const s = [sx, sy, sz];
        const v = (a: number) => vertex(a, s[a]!, s[(a + 1) % 3]!, s[(a + 2) % 3]!);
        tri(v(0), v(1), v(2));
      }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

const bevelCache = new Map<string, T.BufferGeometry>();
/** A box with a small rounded edge (catches the light like folded sheet steel). Shared per size: never dispose. */
export function bevel(w: number, h: number, d: number, r = 0.004): T.BufferGeometry {
  const k = `${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${r}`;
  let g = bevelCache.get(k);
  if (!g) {
    g = bevelBox(w, h, d, Math.min(r, w / 2.5, h / 2.5, d / 2.5));
    bevelCache.set(k, g);
  }
  return g;
}
