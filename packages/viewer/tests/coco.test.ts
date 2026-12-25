import { describe, expect, it } from 'vitest';
import { boxesOf, Coco, hullArea, inFront, readme, worthABox } from '../src/export/coco';

/** An id picture as the graphics card gives it: bottom row first. */
function picture(w: number, h: number, paint: (x: number, y: number) => number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const id = paint(x, y);
      const i = ((h - 1 - y) * w + x) * 4;
      px[i] = id & 255;
      px[i + 1] = id >> 8;
      px[i + 3] = 255;
    }
  return px;
}

describe('boxes from an id picture', () => {
  it('reads tight boxes from the top left, and ids over 255', () => {
    const b = boxesOf(
      picture(40, 30, (x, y) => (x >= 4 && x < 14 && y >= 2 && y < 7 ? 1 : x >= 20 && x < 32 && y >= 10 && y < 30 ? 700 : 0)),
      40,
      30,
    );
    expect(b.get(1)).toEqual({ x0: 4, y0: 2, x1: 14, y1: 7, pixels: 50 });
    expect(b.get(700)).toEqual({ x0: 20, y0: 10, x1: 32, y1: 30, pixels: 240 });
    expect(b.size).toBe(2);
  });
  it('counts only what can be seen of an item behind another', () => {
    const b = boxesOf(
      picture(40, 30, (x, y) => (x >= 10 && x < 20 ? 2 : y >= 5 && y < 15 && x >= 5 && x < 25 ? 1 : 0)),
      40,
      30,
    );
    expect(b.get(1)).toEqual({ x0: 5, y0: 5, x1: 25, y1: 15, pixels: 100 });
  });
});

describe('which boxes are kept', () => {
  const box = (w: number, h: number, pixels = w * h) => ({ x0: 0, y0: 0, x1: w, y1: h, pixels });
  it('measures the outline of an item in the picture', () => {
    const square: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [5, 5],
      [5, 0],
    ];
    expect(hullArea(square)).toBe(100);
  });
  it('cuts an item that runs past the camera at the near plane', () => {
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i): [number, number, number] => [i & 4 ? 1 : -1, i & 2 ? 1 : -1, i & 1 ? 2 : -6]);
    const pts = inFront(corners, 0.1);
    expect(pts).toHaveLength(8);
    expect(pts.every((p) => p[2] <= -0.1)).toBe(true);
    expect(pts.filter((p) => p[2] === -0.1).map((p) => [p[0], p[1]])).toContainEqual([1, 1]);
    expect(
      inFront(
        corners.map(([x, y]) => [x, y, 3]),
        0.1,
      ),
    ).toEqual([]);
  });
  it('drops slivers, specks and items that are mostly hidden', () => {
    expect(worthABox(box(100, 100), 10000, 1e6)).toBe(true);
    expect(worthABox(box(100, 100, 3000), 10000, 1e6)).toBe(false);
    expect(worthABox(box(4, 200), 800, 1e6)).toBe(false);
  });
  it('keeps a long lineup that fills the picture and runs out of it', () => {
    expect(worthABox(box(600, 500), 3e6, 960 * 720)).toBe(true);
  });
});

describe('the COCO file', () => {
  const c = new Coco();
  const box = { x0: 10, y0: 20, x1: 110, y1: 70, pixels: 4200 };
  c.add('images/0001.jpg', 960, 720, [
    { category: 'lv-switchgear', group: 'unit', box, tag: 'SWG', node: 'swg' },
    { category: 'breaker', group: 'device', box, tag: 'B1', node: 'b1' },
  ]);
  c.add('images/0002.jpg', 960, 720, [{ category: 'breaker', group: 'device', box, tag: 'B2', node: 'b2' }]);
  const file = JSON.parse(JSON.stringify(c.toJSON('Test plant'))) as {
    info: { description: string };
    images: { id: number }[];
    annotations: { id: number; image_id: number; category_id: number; bbox: number[]; area: number; iscrowd: number; attributes: { tag: string } }[];
    categories: { id: number; name: string }[];
  };
  it('uses each class once and points every box at a picture and a class', () => {
    expect(file.categories.map((q) => q.name)).toEqual(['lv-switchgear', 'breaker']);
    expect(new Set(file.annotations.map((a) => a.id)).size).toBe(3);
    for (const a of file.annotations) {
      expect(file.images.some((i) => i.id === a.image_id)).toBe(true);
      expect(file.categories.some((k) => k.id === a.category_id)).toBe(true);
    }
    expect(c.counts).toEqual({ images: 2, boxes: 3 });
  });
  it('writes x, y, width, height and the visible area', () => {
    expect(file.annotations[0]).toMatchObject({ bbox: [10, 20, 100, 50], area: 4200, iscrowd: 0, attributes: { tag: 'SWG' } });
  });
  it('says that the pictures are drawn, in the file and in the readme', () => {
    expect(file.info.description).toMatch(/synthetic/i);
    const text = readme('Test plant', 2, 3, ['breaker']);
    expect(text).toMatch(/not photographs/);
    expect(text).toMatch(/do not show whether equipment is energized/);
  });
});
