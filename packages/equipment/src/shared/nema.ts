/**
 * NEMA MG 1 T-frame motors: which frame a horsepower rating gets, and how big that frame is.
 * Totally enclosed, fan cooled, 4 pole. Inches, as the charts print them.
 */
export interface MotorFrame {
  frame: string;
  /** shaft height above the feet */
  D: number;
  /** half the distance between the foot holes, side to side */
  E: number;
  /** distance between the foot holes, front to back */
  F2: number;
  /** shaft shoulder to the front foot holes */
  BA: number;
  /** shaft beyond the shoulder */
  N: number;
  /** shaft diameter */
  U: number;
  /** width of the frame over the fins */
  P: number;
  /** shaft centre to the outside of the terminal box */
  AB: number;
  /** overall length with the shaft, approximate */
  C: number;
}
const row = (frame: string, D: number, E: number, F2: number, BA: number, N: number, U: number, P: number, AB: number, C: number): MotorFrame => ({
  frame,
  D,
  E,
  F2,
  BA,
  N,
  U,
  P,
  AB,
  C,
});

/** D, E, 2F, BA, N, U, P, AB from the NEMA quick reference chart; C from the pump setting plans. */
export const FRAMES: Readonly<Record<string, MotorFrame>> = Object.fromEntries(
  [
    row('143T', 3.5, 2.75, 4, 2.25, 2.5, 0.875, 6.625, 5.25, 13),
    row('145T', 3.5, 2.75, 5, 2.25, 2.5, 0.875, 6.625, 5.25, 14),
    row('182T', 4.5, 3.75, 4.5, 2.75, 3.5625, 1.125, 7.875, 5.875, 15),
    row('184T', 4.5, 3.75, 5.5, 2.75, 3.5625, 1.125, 7.875, 5.875, 15),
    row('213T', 5.25, 4.25, 5.5, 3.5, 3.875, 1.375, 9.5625, 7.375, 18),
    row('215T', 5.25, 4.25, 7, 3.5, 3.875, 1.375, 9.5625, 7.375, 19),
    row('254T', 6.25, 5, 8.25, 4.25, 4.3125, 1.625, 12.9375, 9.625, 24),
    row('256T', 6.25, 5, 10, 4.25, 4.3125, 1.625, 12.9375, 9.625, 25),
    row('284T', 7, 5.5, 9.5, 4.75, 4.875, 1.875, 14.625, 13.125, 27),
    row('286T', 7, 5.5, 11, 4.75, 4.875, 1.875, 14.625, 13.125, 28),
    row('324T', 8, 6.25, 10.5, 5.25, 5.5, 2.125, 16.5, 14.125, 29),
    row('326T', 8, 6.25, 12, 5.25, 5.5, 2.125, 16.5, 14.125, 31),
    row('364T', 9, 7, 11.25, 5.875, 6.25, 2.375, 19.5, 18.0625, 33),
    row('365T', 9, 7, 12.25, 5.875, 6.25, 2.375, 19.5, 18.0625, 34),
    row('405T', 10, 8, 13.75, 6.625, 7.3125, 2.875, 22.5, 19.3125, 38),
    row('444T', 11, 9, 14.5, 7.5, 8.5625, 3.375, 27.57, 22.68, 45),
    row('445T', 11, 9, 16.5, 7.5, 8.5625, 3.375, 27.57, 22.68, 46),
    row('447T', 11, 9, 20, 7.5, 8.5625, 3.375, 27.57, 23.86, 52),
    row('449T', 11, 9, 25, 7.5, 8.5625, 3.375, 27.57, 23.86, 57),
  ].map((f) => [f.frame, f]),
);

/** Standard horsepower and its frame at 1800 rpm. NEMA stops assigning frames at 150 hp; the last rows are common practice. */
const BY_HP: readonly [number, string][] = [
  [1, '143T'],
  [1.5, '145T'],
  [2, '145T'],
  [3, '182T'],
  [5, '184T'],
  [7.5, '213T'],
  [10, '215T'],
  [15, '254T'],
  [20, '256T'],
  [25, '284T'],
  [30, '286T'],
  [40, '324T'],
  [50, '326T'],
  [60, '364T'],
  [75, '365T'],
  [100, '405T'],
  [125, '444T'],
  [150, '445T'],
  [200, '447T'],
  [250, '449T'],
];

const HP_KW = 0.7457;
/** Horsepower ratings above the frame table, as motors and starters are sold. */
const LARGE_HP = [300, 350, 400, 450, 500, 600, 700, 800] as const;
/** The standard horsepower of a rating in kW: 75 kW is a 100 hp motor and 300 kW a 400 hp one, so 2 percent is allowed. */
export function standardHp(kw: number): number {
  const want = kw / HP_KW / 1.02;
  return BY_HP.find(([h]) => h >= want)?.[0] ?? LARGE_HP.find((h) => h >= want) ?? want;
}
/** The motor for a rating: the first standard horsepower that covers it. 75 kW is a 100 hp motor, so 2 percent is allowed. */
export function motorFor(kw: number | null | undefined): { hp: number; frame: MotorFrame } {
  const want = (kw && kw > 0 ? kw : 11) / HP_KW / 1.02;
  const [hp, f] = BY_HP.find(([h]) => h >= want) ?? BY_HP[BY_HP.length - 1]!;
  return { hp, frame: FRAMES[f]! };
}

/** Heavy duty 600 V three pole enclosed switch: amps, height, width with handle, depth with handle, in inches. */
const SWITCHES: readonly [number, number, number, number][] = [
  [60, 15.375, 9.1875, 7.25],
  [100, 20.375, 10.6875, 7.25],
  [200, 30.875, 13.1875, 8.25],
  [400, 40, 21.5, 12.0625],
  [600, 48, 21.5, 12.0625],
];
export interface SwitchBox {
  a: number;
  h: number;
  w: number;
  d: number;
}
/** Local disconnect for a motor load, by 125 percent of its full load current. Metres. */
export function switchFor(kw: number | null | undefined, v: number | null | undefined): SwitchBox {
  const fla = ((kw && kw > 0 ? kw : 11) * 1000) / (Math.sqrt(3) * (v && v > 0 ? v : 480) * 0.9 * 0.93);
  const [a, h, w, d] = SWITCHES.find((s) => s[0] >= fla * 1.25) ?? SWITCHES[SWITCHES.length - 1]!;
  return { a, h: h * 0.0254, w: w * 0.0254, d: d * 0.0254 };
}
