/** Boxes from an id picture, and the COCO file. Pure. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  pixels: number;
}
/** One box per id from an RGBA id picture (id = r + 256 g, 0 is nothing), read from the bottom row up. */
export function boxesOf(px: Uint8Array | Uint8ClampedArray, w: number, h: number): Map<number, Box> {
  const out = new Map<number, Box>();
  for (let row = 0; row < h; row++) {
    const y = h - 1 - row;
    for (let x = 0; x < w; x++) {
      const i = (row * w + x) * 4;
      const id = px[i]! + px[i + 1]! * 256;
      if (!id) continue;
      const b = out.get(id);
      if (!b) out.set(id, { x0: x, y0: y, x1: x + 1, y1: y + 1, pixels: 1 });
      else {
        if (x < b.x0) b.x0 = x;
        if (x + 1 > b.x1) b.x1 = x + 1;
        if (y < b.y0) b.y0 = y;
        if (y + 1 > b.y1) b.y1 = y + 1;
        b.pixels++;
      }
    }
  }
  return out;
}

/** Area of the convex hull of points in a plane: the outline of a box in the picture. */
export function hullArea(pts: readonly (readonly [number, number])[]): number {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: readonly [number, number], a: readonly [number, number], b: readonly [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: typeof p) => {
    const s: (readonly [number, number])[] = [];
    for (const q of list) {
      while (s.length > 1 && cross(s[s.length - 2]!, s[s.length - 1]!, q) <= 0) s.pop();
      s.push(q);
    }
    s.pop();
    return s;
  };
  const hull = [...half(p), ...half([...p].reverse())];
  let a = 0;
  hull.forEach((q, i) => {
    const r = hull[(i + 1) % hull.length]!;
    a += q[0] * r[1] - r[0] * q[1];
  });
  return Math.abs(a) / 2;
}

/**
 * The part of a box in front of the camera, as points. `corners` are in camera space, looking along
 * -z, ordered so that two corners on one edge differ in one bit of their index. A lineup that runs
 * past the camera has corners behind it; those edges end at the near plane.
 */
export function inFront(corners: readonly (readonly [number, number, number])[], near: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  corners.forEach((a, i) => {
    if (a[2] <= -near) out.push([...a]);
    for (const bit of [1, 2, 4]) {
      const b = corners[i ^ bit]!;
      if (i & bit || a[2] <= -near === b[2] <= -near) continue;
      const k = (-near - a[2]) / (b[2] - a[2]);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, -near]);
    }
  });
  return out;
}

/**
 * Enough of the item is in the picture, and it is large enough to learn from. A long lineup in a
 * narrow aisle never shows a third of itself; it counts when it fills a tenth of the picture.
 */
export function worthABox(b: Box, whole: number, picture: number, minSide = 8, minShare = 0.35): boolean {
  return b.x1 - b.x0 >= minSide && b.y1 - b.y0 >= minSide && b.pixels >= Math.min(whole * minShare, picture * 0.1);
}

export interface Found {
  category: string;
  group: string;
  box: Box;
  tag: string;
  node: string;
}
export class Coco {
  private categories = new Map<string, { id: number; name: string; supercategory: string }>();
  private images: { id: number; file_name: string; width: number; height: number }[] = [];
  private annotations: object[] = [];
  add(file: string, width: number, height: number, found: readonly Found[]): void {
    const image = this.images.length + 1;
    this.images.push({ id: image, file_name: file, width, height });
    for (const f of found) {
      let c = this.categories.get(f.category);
      if (!c) this.categories.set(f.category, (c = { id: this.categories.size + 1, name: f.category, supercategory: f.group }));
      const { x0, y0, x1, y1, pixels } = f.box;
      this.annotations.push({
        id: this.annotations.length + 1,
        image_id: image,
        category_id: c.id,
        bbox: [x0, y0, x1 - x0, y1 - y0],
        area: pixels,
        iscrowd: 0,
        attributes: { tag: f.tag, node: f.node },
      });
    }
  }
  get counts() {
    return { images: this.images.length, boxes: this.annotations.length };
  }
  toJSON(name: string) {
    return {
      info: { description: `Synthetic pictures of ${name}, drawn by Open Line 3D. No photographs.`, version: '1.0' },
      licenses: [],
      images: this.images,
      annotations: this.annotations,
      categories: [...this.categories.values()],
    };
  }
}
export function readme(name: string, images: number, boxes: number, classes: readonly string[]): string {
  return `Synthetic pictures of ${name}

These ${images} pictures are drawn by a computer from a one-line diagram. They are not photographs.
Rooms, wear, dirt, light and labels differ from a real site. A model trained only on them needs a
check with photographs from real rooms before anyone relies on it.

images/            the pictures, as JPEG
annotations.json   ${boxes} boxes in COCO format: [x, y, width, height] in pixels from the top left

A box holds the part of an item that can be seen. An item gets no box when less than about a third
of it is in view, unless that part fills a tenth of the picture, or when it is smaller than 8 pixels.

Classes
${classes.map((c) => `  ${c}`).join('\n')}

The boxes carry the tag and the node of the one-line in "attributes".
The pictures do not show whether equipment is energized. Do not use them for that.
`;
}
