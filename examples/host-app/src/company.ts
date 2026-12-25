// The product that is there already: its own words, its own ids, its own coordinates. All invented.

export type Category = 'SRC' | 'GEN' | 'TX' | 'CB' | 'BUS' | 'XFER' | 'LOAD';
export interface Item {
  id: string;
  tagNo: string;
  cat: Category;
  /** the cabinet it is built into */
  gear?: string;
  volts?: number;
  /** secondary side of a transformer */
  voltsOut?: number;
  amps?: number;
  kva?: number;
  kw?: number;
  /** of a breaker: main, feeder or generator breaker */
  fn?: 'M' | 'F' | 'G';
  use?: 'PUMP' | 'RACKS' | 'COOLING';
  x: number;
  y: number;
}
export interface Gear {
  id: string;
  tagNo: string;
  type: 'SWGR' | 'PNL';
  volts: number;
  amps: number;
}
/** `at` tells the two inputs of a transfer switch apart. */
export type Link = { from: string; to: string; at?: 'NORM' | 'EMERG' };
export interface Drawing {
  id: string;
  site: string;
  gear: Gear[];
  items: Item[];
  links: Link[];
}
/** What the control system reports for one item: O open, C closed, T tripped. */
export interface Reading {
  status?: 'O' | 'C' | 'T';
  locks?: number;
}

const chain = (...ids: string[]): Link[] => ids.slice(1).map((to, i) => ({ from: ids[i]!, to }));

export const drawing: Drawing = {
  id: 'pumping-plant',
  site: 'Pumping plant',
  gear: [
    { id: 'g1', tagNo: 'SWGR-1', type: 'SWGR', volts: 480, amps: 3000 },
    { id: 'g2', tagNo: 'PNL-2', type: 'PNL', volts: 480, amps: 400 },
  ],
  items: [
    { id: 'i01', tagNo: 'UTILITY', cat: 'SRC', volts: 13800, x: 150, y: 30 },
    { id: 'i02', tagNo: 'T-1', cat: 'TX', volts: 13800, voltsOut: 480, kva: 2000, x: 150, y: 95 },
    { id: 'i03', tagNo: 'CB-M1', cat: 'CB', gear: 'g1', amps: 3000, fn: 'M', x: 150, y: 160 },
    { id: 'i04', tagNo: 'BUS-1', cat: 'BUS', gear: 'g1', amps: 3000, x: 150, y: 225 },
    { id: 'i05', tagNo: 'CB-F1', cat: 'CB', gear: 'g1', amps: 600, fn: 'F', x: 70, y: 290 },
    { id: 'i06', tagNo: 'CB-F2', cat: 'CB', gear: 'g1', amps: 400, fn: 'F', x: 230, y: 290 },
    { id: 'i07', tagNo: 'RACKS', cat: 'LOAD', use: 'RACKS', kw: 200, x: 70, y: 355 },
    { id: 'i08', tagNo: 'GEN-1', cat: 'GEN', volts: 480, kw: 500, x: 350, y: 225 },
    { id: 'i09', tagNo: 'CB-G1', cat: 'CB', amps: 800, fn: 'G', x: 350, y: 290 },
    { id: 'i10', tagNo: 'ATS-1', cat: 'XFER', volts: 480, amps: 400, x: 290, y: 355 },
    { id: 'i11', tagNo: 'CB-P0', cat: 'CB', gear: 'g2', amps: 400, fn: 'M', x: 290, y: 420 },
    { id: 'i12', tagNo: 'BUS-2', cat: 'BUS', gear: 'g2', amps: 400, x: 290, y: 485 },
    { id: 'i13', tagNo: 'CB-P1', cat: 'CB', gear: 'g2', amps: 100, fn: 'F', x: 210, y: 550 },
    { id: 'i14', tagNo: 'CB-P2', cat: 'CB', gear: 'g2', amps: 60, fn: 'F', x: 370, y: 550 },
    { id: 'i15', tagNo: 'P-101', cat: 'LOAD', use: 'PUMP', kw: 45, x: 210, y: 615 },
    { id: 'i16', tagNo: 'AC-1', cat: 'LOAD', use: 'COOLING', kw: 20, x: 370, y: 615 },
  ],
  links: [
    ...chain('i01', 'i02', 'i03', 'i04', 'i05', 'i07'),
    ...chain('i04', 'i06'),
    { from: 'i06', to: 'i10', at: 'NORM' },
    ...chain('i08', 'i09'),
    { from: 'i09', to: 'i10', at: 'EMERG' },
    ...chain('i10', 'i11', 'i12', 'i13', 'i15'),
    ...chain('i12', 'i14', 'i16'),
  ],
};

export const readings: Record<string, Reading> = {
  ...Object.fromEntries(drawing.items.filter((i) => i.cat === 'CB').map((i) => [i.id, { status: 'C' } satisfies Reading])),
  i13: { status: 'O', locks: 2 },
};
