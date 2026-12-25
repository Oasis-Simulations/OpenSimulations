/**
 * Best pairing of rows with columns: the largest total weight, each column used at most once.
 * Rows may stay without a column. The Hungarian method on a list of possible pairs.
 */
export function assign(rows: number, cols: number, weight: (row: number, col: number) => number): number[] {
  // one spare column per row, so that a row can stay free
  const m = cols + rows;
  const u = new Float64Array(rows + 1);
  const v = new Float64Array(m + 1);
  const owner = new Int32Array(m + 1);
  const way = new Int32Array(m + 1);
  const cost = (r: number, c: number) => (c < cols ? -weight(r, c) : 0);
  for (let r = 1; r <= rows; r++) {
    owner[0] = r;
    let c0 = 0;
    const least = new Float64Array(m + 1).fill(Infinity);
    const used = new Uint8Array(m + 1);
    do {
      used[c0] = 1;
      const r0 = owner[c0]!;
      let delta = Infinity;
      let c1 = 0;
      for (let c = 1; c <= m; c++) {
        if (used[c]) continue;
        const d = cost(r0 - 1, c - 1) - u[r0]! - v[c]!;
        if (d < least[c]!) {
          least[c] = d;
          way[c] = c0;
        }
        if (least[c]! < delta) {
          delta = least[c]!;
          c1 = c;
        }
      }
      for (let c = 0; c <= m; c++) {
        if (used[c]) {
          u[owner[c]!]! += delta;
          v[c]! -= delta;
        } else least[c]! -= delta;
      }
      c0 = c1;
    } while (owner[c0] !== 0);
    do {
      const c1 = way[c0]!;
      owner[c0] = owner[c1]!;
      c0 = c1;
    } while (c0);
  }
  const out = new Array<number>(rows).fill(-1);
  for (let c = 1; c <= cols; c++) if (owner[c]) out[owner[c]! - 1] = c - 1;
  return out;
}
