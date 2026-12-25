/** Sheet steel that every lineup is made of: shell, doors, covers, latches, bolts. Static parts only. */
import { ansi61, ansi61Dark, blackPlastic, brushedSteel, darkSteel, galvanized, punchedField, seamFrame, type Batch, type V3 } from '@openline3d/scene-kit';

export const GAP = 0.0025;
/** Door and cover thickness; their outer face is the front plane of the unit. */
export const DOOR = 0.016;

const slotMat = darkSteel;

/** The body behind the doors. The front stays 2 mm behind them, dark, so that door gaps read as gaps. */
export function shell(b: Batch, x0: number, x1: number, y0: number, y1: number, d: number, rear = DOOR) {
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const zf = d / 2 - DOOR - 0.002;
  const zr = -d / 2 + rear + 0.002;
  b.bevel(ansi61(), w - 0.002, y1 - y0, zf - zr, 0.004, [cx, (y0 + y1) / 2, (zf + zr) / 2], undefined, true);
  b.box(slotMat(), w - 0.012, y1 - y0 - 0.012, 0.001, [cx, (y0 + y1) / 2, zf + 0.0008]);
  if (rear > 0) b.box(slotMat(), w - 0.012, y1 - y0 - 0.012, 0.001, [cx, (y0 + y1) / 2, zr - 0.0008]);
}

/** Base channel, set back a little under the doors, with the shadow line below them. */
export function base(b: Batch, x0: number, x1: number, h: number, d: number) {
  b.box(ansi61Dark(), x1 - x0, h, d - 0.036, [(x0 + x1) / 2, h / 2, 0], undefined, true);
  b.box(slotMat(), x1 - x0 - 0.01, 0.004, 0.004, [(x0 + x1) / 2, h - 0.0045, d / 2 - 0.0185]);
}

/** A flat cover or door leaf with its outer face at z. */
export function leaf(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number) {
  const at = [(x0 + x1) / 2, (y0 + y1) / 2] as const;
  b.bevel(ansi61(), x1 - x0 - 2 * GAP, y1 - y0 - 2 * GAP, DOOR, 0.003, [...at, z - DOOR / 2]);
  seamFrame(b, ansi61(), x1 - x0, y1 - y0, [...at, z + 0.0004], GAP);
}
export function screw(b: Batch, x: number, y: number, z: number, r = 0.0065) {
  b.cyl(brushedSteel(), r * 0.86, r, 0.004, 8, [x, y, z + 0.002], [Math.PI / 2, 0, 0]);
}
/** A bolted cover: a leaf with screws down both sides. */
export function cover(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number) {
  leaf(b, x0, x1, y0, y1, z);
  const h = y1 - y0;
  const n = h < 0.12 ? 1 : Math.max(2, Math.round(h / 0.42) + 1);
  const inset = Math.min(0.028, h / 2);
  for (let i = 0; i < n; i++) {
    const y = n === 1 ? (y0 + y1) / 2 : y0 + inset + ((h - 2 * inset) * i) / (n - 1);
    for (const x of [x0 + 0.022, x1 - 0.022]) screw(b, x, y, z);
  }
}
/** Quarter-turn latch: escutcheon, knob with two wings, key cylinder in the middle. */
export function latch(b: Batch, x: number, y: number, z: number) {
  b.cyl(blackPlastic(), 0.0185, 0.0195, 0.003, 24, [x, y, z + 0.0015], [Math.PI / 2, 0, 0]);
  b.cyl(blackPlastic(), 0.0115, 0.014, 0.014, 20, [x, y, z + 0.01], [Math.PI / 2, 0, 0]);
  b.bevel(blackPlastic(), 0.0105, 0.05, 0.012, 0.0035, [x, y, z + 0.015]);
  b.cyl(brushedSteel(), 0.0048, 0.0048, 0.001, 14, [x, y, z + 0.0215], [Math.PI / 2, 0, 0]);
  b.box(slotMat(), 0.0012, 0.006, 0.0006, [x, y, z + 0.0221]);
}
export function hinges(b: Batch, x: number, y0: number, y1: number, z: number) {
  const h = y1 - y0;
  for (const f of h > 0.9 ? [0.12, 0.5, 0.88] : [0.17, 0.83]) {
    const y = y0 + h * f;
    for (const k of [-1, 0, 1]) b.cyl(ansi61(), 0.0062, 0.0062, 0.0205, 12, [x, y + k * 0.022, z + 0.0025]);
    b.cyl(brushedSteel(), 0.0036, 0.0036, 0.072, 8, [x, y, z + 0.0025]);
  }
}
/** A hinged door: hinges on the left, latch on the right. */
export function door(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number, latchY = (y0 + y1) / 2) {
  leaf(b, x0, x1, y0, y1, z);
  hinges(b, x0 + 0.008, y0, y1, z);
  latch(b, x1 - 0.036, latchY, z);
}
/** Rows of pressed louvres. */
export function louvres(b: Batch, cx: number, cy: number, w: number, rows: number, z: number, pitch = 0.024) {
  for (let i = 0; i < rows; i++) {
    const y = cy + (i - (rows - 1) / 2) * pitch;
    b.box(slotMat(), w, 0.008, 0.001, [cx, y - 0.004, z + 0.001]);
    b.box(ansi61(), w + 0.006, 0.007, 0.007, [cx, y + 0.0035, z + 0.0025], [0.5, 0, 0]);
  }
}
/** A field of square punched holes. */
export function grille(b: Batch, cx: number, cy: number, w: number, h: number, z: number, pitch = 0.016) {
  punchedField(b, ansi61(), w, h, [cx, cy, z + 0.001], pitch);
}
/** A thin backing for a printed plate, so that it has an edge. */
export function backing(b: Batch, w: number, h: number, pos: V3, t = 0.002) {
  b.box(plateEdge(), w, h, t, [pos[0], pos[1], pos[2] + t / 2]);
}
const plateEdge = () => ansi61();

/** Rear of one section: covers one above the other, lift handles, vents. The batch frame looks out of the rear. */
export function rearCovers(b: Batch, x0: number, x1: number, y0: number, y1: number, z: number, rows = 2) {
  const h = (y1 - y0) / rows;
  const cx = (x0 + x1) / 2;
  const w = x1 - x0;
  for (let i = 0; i < rows; i++) {
    const a = y0 + h * i;
    cover(b, x0, x1, a, a + h, z);
    for (const s of [-1, 1]) {
      const x = cx + s * w * 0.27;
      b.box(blackPlastic(), 0.016, 0.1, 0.006, [x, a + h * 0.56, z + 0.023]);
      for (const t of [-1, 1]) b.box(blackPlastic(), 0.014, 0.012, 0.022, [x, a + h * 0.56 + t * 0.044, z + 0.011]);
    }
  }
  louvres(b, cx, y0 + 0.17, w * 0.62, 6, z);
  louvres(b, cx, y1 - 0.17, w * 0.62, 6, z);
}

/** Side sheet: the end panel, in the pieces it is really made of, with its bolts. The frame looks out of the side. */
export function endPanel(b: Batch, d: number, y0: number, y1: number, t: number, joints: readonly number[]) {
  const zs = [-d / 2, ...joints, d / 2];
  for (let i = 1; i < zs.length; i++) {
    const a = zs[i - 1]!;
    const c = zs[i]!;
    b.bevel(ansi61(), c - a - GAP, y1 - y0, t, 0.003, [(a + c) / 2, (y0 + y1) / 2, -t / 2], undefined, true);
    if (joints.length) seamFrame(b, ansi61(), c - a, y1 - y0, [(a + c) / 2, (y0 + y1) / 2, 0.0004], GAP / 2);
    const n = 5;
    for (let k = 0; k < n; k++) for (const x of [a + 0.035, c - 0.035]) screw(b, x, y0 + 0.06 + ((y1 - y0 - 0.12) * k) / (n - 1), 0, 0.007);
  }
  b.box(slotMat(), d - 0.02, y1 - y0 - 0.02, 0.002, [0, (y0 + y1) / 2, -t + 0.001]);
}

/** Roof of one section: a front sheet, and a removable conduit plate over the cable space at the rear. */
export function roof(b: Batch, x0: number, x1: number, h: number, d: number, cable: number) {
  const cx = (x0 + x1) / 2;
  const w = x1 - x0;
  const zc = -d / 2 + 0.05 + cable / 2;
  b.box(slotMat(), w - 0.05, 0.001, cable + 0.012, [cx, h + 0.0003, zc]);
  b.box(galvanized(), w - 0.062, 0.003, cable, [cx, h + 0.002, zc]);
  for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) b.cyl(brushedSteel(), 0.006, 0.007, 0.005, 8, [cx + sx * (w / 2 - 0.045), h + 0.005, zc + sz * (cable / 2 - 0.02)]);
}
/** Where a lifting bracket was bolted on for the crane. Removal is optional once the gear stands; here it is off and its bolts are back in the roof. */
export function liftingBolts(b: Batch, x: number, z: number, h: number) {
  for (const e of [-1, 1]) {
    b.cyl(brushedSteel(), 0.014, 0.014, 0.004, 16, [x, h + 0.002, z + e * 0.026]);
    b.cyl(brushedSteel(), 0.0095, 0.0095, 0.007, 6, [x, h + 0.0075, z + e * 0.026]);
  }
}
