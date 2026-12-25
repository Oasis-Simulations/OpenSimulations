/** Sound-attenuated outdoor enclosures on a subbase tank for about 24 hours at full load, in metres. */
export interface Enclosure {
  /** largest standby rating this row covers */
  kw: number;
  L: number;
  W: number;
  H: number;
  /** how much the tank adds to the height; the tables of the smallest sets print it with its 110 mm skid */
  tank: number;
}

/** Read from size tables; the spec's `sources` name the document for each range. */
export const ENCLOSURES: readonly Enclosure[] = [
  { kw: 20, L: 1.969, W: 0.882, H: 1.649, tank: 0.322 },
  { kw: 30, L: 1.969, W: 0.882, H: 1.759, tank: 0.432 },
  { kw: 60, L: 2.32, W: 1.07, H: 1.838, tank: 0.373 },
  { kw: 100, L: 2.821, W: 1.156, H: 2.081, tank: 0.508 },
  { kw: 150, L: 3.532, W: 1.153, H: 2.222, tank: 0.483 },
  { kw: 200, L: 4.094, W: 1.338, H: 2.508, tank: 0.483 },
  { kw: 300, L: 4.121, W: 1.338, H: 2.731, tank: 0.838 },
  { kw: 350, L: 5.844, W: 1.423, H: 3.062, tank: 0.762 },
  { kw: 500, L: 5.844, W: 1.423, H: 3.138, tank: 0.838 },
  { kw: 600, L: 6.045, W: 1.883, H: 3.309, tank: 0.737 },
  { kw: 1000, L: 7.309, W: 2.616, H: 3.934, tank: 0.584 },
  { kw: 1750, L: 9.594, W: 3.033, H: 4.214, tank: 0.635 },
  { kw: 2500, L: 11.465, W: 3.488, H: 4.7, tank: 0.559 },
  { kw: Infinity, L: 12.6, W: 3.488, H: 4.7, tank: 0.559 },
];

/** A set with no rating is drawn at 200 kW, a common size for one building. */
export const enclosureFor = (kw: number | null): Enclosure => ENCLOSURES.find((e) => e.kw >= (kw && kw > 0 ? kw : 200))!;
