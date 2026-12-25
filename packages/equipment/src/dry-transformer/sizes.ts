import { inch } from '../shared/resolve';

export interface DrySize {
  /** `hood`: small ventilated type with a rain hood front and rear. `panel`: substation type behind lift-off mesh panels. */
  form: 'hood' | 'panel';
  kva: number;
  W: number;
  D: number;
  H: number;
  /** the rating is past one end of the table, so the case is that of the nearest rating in it */
  beyond: boolean;
}

type Row = readonly [kva: number, H: number, W: number, D: number];
const pick = (rows: readonly Row[], form: DrySize['form'], kva: number): DrySize => {
  const last = rows[rows.length - 1]!;
  const r = rows.find((x) => x[0] >= kva) ?? last;
  return { form, kva: r[0], H: inch(r[1]), W: inch(r[2]), D: inch(r[3]), beyond: kva > last[0] || kva < rows[0]![0] };
};

/** 600 V class, inches: height, width, depth over the hoods. */
const LOW: readonly Row[] = [
  [15, 22, 19, 21],
  [30, 25, 22, 22],
  [45, 28, 25, 23.5],
  [75, 32, 27, 26],
  [112.5, 38, 29, 29],
  [150, 42, 33, 32.5],
  [225, 46, 35, 37],
  [300, 52, 35, 37],
  [500, 60, 48, 43.5],
  [750, 72, 52, 44],
  [1000, 81, 66, 61],
];
/** 2.4 and 4.16 kV primary up to 225 kVA: the same style of case as the 600 V class, a size larger. */
const MV5_SMALL: readonly Row[] = [
  [15, 28.8, 25.8, 23.8],
  [30, 28.8, 25.8, 23.8],
  [45, 36, 28.3, 27],
  [112.5, 44.5, 31.5, 29.5],
  [225, 52, 38, 34],
];
/**
 * Substation type by voltage class, from the table for copper windings, stubs up, at 30, 95, 125 and 150 kV
 * impulse level. It starts at 225 kVA. The table for aluminum windings has other cases at some ratings.
 */
const MV5: readonly Row[] = [
  [225, 64, 49, 42],
  [500, 64, 49, 42],
  [750, 82, 60, 50],
  [1000, 72, 68, 50],
  [2000, 78, 78, 48],
  [2500, 91.5, 84, 54],
  [3000, 91.5, 90, 54],
];
const MV15: readonly Row[] = [
  [225, 72, 68, 50],
  [300, 72, 68, 50],
  [750, 91.5, 84, 54],
  [1500, 91.5, 90, 54],
  [2500, 91.5, 96, 54],
  [3000, 91.5, 102, 54],
  [5000, 110, 102, 60],
];
const MV25: readonly Row[] = [
  [225, 91.5, 72, 54],
  [300, 91.5, 84, 54],
  [500, 91.5, 84, 60],
  [1000, 91.5, 90, 60],
  [2000, 91.5, 102, 72],
  [3000, 110, 102, 72],
];
const MV35: readonly Row[] = [
  [225, 91.5, 90, 72],
  [500, 91.5, 90, 72],
  [1000, 91.5, 96, 72],
  [1500, 91.5, 102, 72],
  [2500, 110, 108, 72],
];

/** No rating on the drawing: 75 kVA below 1000 V, 1000 kVA above. `vHigh` is the higher of the two voltages, also on a step-up unit. */
export function drySizeFor(kva: number | null, vHigh: number): DrySize {
  if (vHigh <= 1000) return pick(LOW, 'hood', kva ?? 75);
  if (vHigh <= 5000 && kva !== null && kva <= 225) return pick(MV5_SMALL, 'hood', kva);
  const rows = vHigh <= 5000 ? MV5 : vHigh <= 15000 ? MV15 : vHigh <= 25000 ? MV25 : MV35;
  return pick(rows, 'panel', kva ?? 1000);
}
/** Room beside a small unit for the conduits that enter its sides. */
export const conduitRoom = (s: DrySize) => (s.form === 'hood' ? 2 * conduitR(s) + 0.05 : 0);
/** Outside radius of those conduits: 1 1/4 in at 15 kVA to 4 in at 500 kVA and up. */
export const conduitR = (s: DrySize) => (s.kva <= 30 ? 0.021 : s.kva <= 75 ? 0.03 : s.kva <= 150 ? 0.037 : s.kva <= 300 ? 0.045 : 0.057);
/** Front panels of the substation type: how many, and how wide each one is. */
export function panelsOf(s: DrySize) {
  const n = Math.max(2, Math.round(s.W / 0.58));
  return { n, pw: (s.W - 0.03) / n };
}
/** Middle of the front panel `i`, from the left. */
export const panelX = (s: DrySize, i: number) => -s.W / 2 + 0.015 + panelsOf(s).pw * (i + 0.5);
/** The two hoods of the small type: how far each one stands out, and how far it comes down from the top sheet. */
export function hoodOf(s: DrySize) {
  const over = Math.min(0.085, s.D * 0.13);
  return { over, bodyD: s.D - 2 * over, top: s.H - 0.004, drop: Math.min(0.17, s.H * 0.17) };
}
/** Middle and size of the nameplate: under the front hood, or on the plain sheet of a panel left of the middle. */
export function plateAt(s: DrySize): { x: number; y: number; z: number; w: number; h: number } {
  if (s.form === 'hood') {
    const { bodyD, top, drop } = hoodOf(s);
    const w = Math.min(0.36, s.W * 0.56);
    const h = w * 0.42;
    return { x: 0, y: top - drop - 0.05 - h / 2, z: bodyD / 2 + 0.003, w, h };
  }
  const { n, pw } = panelsOf(s);
  const { y1, high } = frontOf(s);
  const w = Math.min(0.44, pw * 0.76);
  return { x: panelX(s, Math.floor((n - 1) / 2)), y: Math.min(y1 - high - 0.16, 1.72), z: s.D / 2 - 0.002, w, h: w * 0.42 };
}
/** Height of the base channel of the substation type. */
export const BASE = 0.12;
/** Core and coils of the substation type: bottom and height of the coils, and what stands above them. */
export const COIL = { y0: BASE + 0.4, bus: 0.36, busH: 0.1, clear: 0.06 };
/** The coils are as high as the case allows with the low-voltage bus over them, which stays under the roof sheet at every size. */
export const coilHeight = (s: Pick<DrySize, 'H'>) => Math.min(1.25, s.H * 0.52, s.H - 0.031 - COIL.clear - COIL.busH / 2 - COIL.bus - COIL.y0);
/** The front of the substation type from the floor up: frame, mesh, plain sheet, mesh, frame. */
export function frontOf(s: DrySize) {
  const m = 0.045;
  const y0 = BASE + 0.012;
  const y1 = s.H - 0.035;
  const h = y1 - y0;
  const low = h * 0.27;
  const high = h * 0.2;
  return { m, y0, y1, low, high, plain: [y0 + m + low, y1 - m - high] as const };
}
export const MONITOR = { w: 0.34, h: 0.28 };
/** At eye height where the case is tall enough, and always on the plain sheet between the two rows of mesh. */
export const monitorY = (s: DrySize) => Math.min(1.38, frontOf(s).plain[1] - MONITOR.h / 2 - 0.02);
/** The monitor sits in the middle of the right-hand panel. */
export const monitorX = (s: DrySize) => s.W / 2 - 0.015 - panelsOf(s).pw / 2;
