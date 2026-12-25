import type { PartBox, ResolvedUnit, UnitContext, UnitPort, UnitSpec } from '@openline3d/core';
import { fedFrom } from '../shared/feeds';
import { loadSizeFor, outline, stub, type LoadSize } from './sizes';

export interface LoadBoxProps extends Record<string, unknown> {
  size: LoadSize;
  /** what the box is, in words */
  what: string;
  rating: string;
  from: string;
  volts: number;
}

const WHAT: Record<LoadSize['form'], string> = {
  relay: 'LIGHTING RELAY PANEL',
  'ev-wall': 'VEHICLE CHARGER',
  'ev-post': 'VEHICLE CHARGER',
  elevator: 'ELEVATOR PUMP UNIT',
  bank: 'LOAD BANK',
  roof: 'CONNECTION OF UNIT ON ROOF',
  junction: 'LOAD CONNECTION',
};

/** Outdoor cabinets take their conduit through the bottom, out of the ground. */
const fromBelow = (s: LoadSize) => s.form === 'bank' || s.form === 'ev-post';
/** Middle of the controller box of an elevator pump unit, from the front. */
const ELEV_BOX = 0.12;
/** Where conductors land, from the middle: beside each other near the back. */
export const portX = (s: LoadSize) => (s.form === 'bank' ? 0.14 : fromBelow(s) ? 0.08 : Math.min(0.17, s.W * 0.22));
export const portZ = (s: LoadSize) =>
  s.form === 'bank' ? -s.D / 2 + 0.2 : s.form === 'ev-post' ? -0.08 : s.form === 'elevator' ? s.D / 2 - ELEV_BOX : s.D > 0.3 ? -s.D * 0.25 : 0;

type Place = Pick<ResolvedUnit, 'siting' | 'clearance' | 'rearAccess'>;
/** How each form is installed. The defaults of the spec are those of a box on a wall. */
const PLACE: Partial<Record<LoadSize['form'], Place>> = {
  'ev-post': { siting: 'outdoor', clearance: { front: 0.91, rear: 0.61, side: 0.3, top: 0.3 }, rearAccess: true },
  elevator: { siting: 'floor', clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 } },
  // cooling air comes in low on three sides and leaves hot through the roof
  bank: { siting: 'outdoor', clearance: { front: 1.22, rear: 1.07, side: 0.91, top: 3 }, rearAccess: true },
  roof: { siting: 'outdoor', clearance: { front: 1.07, rear: 0.3, side: 0.3, top: 0.3 } },
};

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, tag, vLine } = ctx.model.nodes.get(id)!;
  const kw = node.rating?.kw ?? null;
  const single = node.rating?.phases === 1;
  const amps = node.rating?.a ?? (kw && vLine > 0 ? (kw * 1000) / ((single ? 1 : Math.sqrt(3)) * vLine * 0.9) : null);
  const s = loadSizeFor(node.load, kw, amps, node.params?.where === 'roof');
  const o = outline(s);
  const below = fromBelow(s);
  const top = s.y0 + s.H + (below ? 0 : stub);
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, s.y0 + s.H / 2, o.back], size: [s.W, s.H, s.D] },
    ...ctx.ids.slice(1).map((n): PartBox => ({ id: n, part: 'cell', center: [0, s.y0 + s.H * 0.4, o.back + s.D / 2 - 0.02], size: [s.W * 0.7, s.H * 0.25, 0.04] })),
  ];
  const y = below ? 0 : top;
  const entry = below ? 'bottom' : 'top';
  const z = o.back + portZ(s);
  const ports: UnitPort[] = ctx.ids.flatMap((n): UnitPort[] => [
    { id: n, end: 'line', at: [-portX(s), y, z], entry },
    { id: n, end: 'load', at: [portX(s), y, z], entry },
  ]);
  // the document's own words, unless they only repeat the plate
  const given = node.name?.toUpperCase();
  const name = given && WHAT[s.form].includes(given.replace(/S$/, '')) ? undefined : given;
  const props: LoadBoxProps = {
    size: s,
    what: WHAT[s.form],
    rating: [name !== tag && name, kw && `${Number(kw.toFixed(1))} kW`, vLine > 0 && `${vLine} V`].filter(Boolean).join('  '),
    from: fedFrom(ctx.model, id),
    volts: vLine,
  };
  return { size: [o.W, top, o.D], parts, ports, props, ...PLACE[s.form] };
}

export const loadBoxSpec: UnitSpec = {
  kind: 'load-box',
  title: 'Load connection box',
  siting: 'wall',
  clearance: { front: 0.91, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Leviton G-6997C, Z-MAX Plus lighting control relay panels',
      where: 'page 4, cabinet table; pages 1 and 2',
      url: 'https://leviton.com/content/dam/leviton/lighting-controls/controls/product_documents/product_specification/Z-MAX-Plus-Lighting-Control-Relay-Panels-R08xx-R24xx-R48xx-English-Data-Sheet.pdf',
      fact: 'Cabinet sizes for 8, 24 and 48 relays; two-line display with keypad; NEMA 1 steel box, surface mounted.',
      basis: 'verified',
    },
    {
      doc: 'ABB Terra AC Wallbox UL data sheet, 2023',
      where: 'pages 1 and 2',
      url: 'https://library.e.abb.com/public/5ca322105eb642a6aca69183d1ed98cf/Terra%20AC%20Wallbox%20Datasheet%2032A40A80A%20UL%202023%20EN.pdf',
      fact: 'AC charger up to 19.2 kW: 400 x 230 x 125 mm, connector parked in the front, cable coiled below.',
      basis: 'verified',
    },
    {
      doc: 'ABB C50 data sheet, V2-2',
      where: 'pages 1 and 3',
      url: 'https://www.assetworks.com/eam/wp-content/uploads/sites/8/2026/06/C50_Datasheet_Global_V2-2_Public_EN.pdf',
      fact: '50 kW charger for indoor and outdoor use, floor mounted: body 1967 x 653 x 235 mm, cables hung from arms at the top corners and beside the body, large screen above two connector holders.',
      basis: 'verified',
    },
    {
      doc: 'FLO SmartDC data sheet, 2025-01-27',
      where: 'page 1 photograph, page 2 dimension drawing, page 3 hardware table',
      url: 'https://flo.com/wp-content/uploads/2025/02/flo-smartdc-specsheet-en-d-2025-01-27.pdf',
      fact: '100 kW charger: 2024 x 1083 x 896 mm from the cabinet edge to the connector holder at the left, roof 50 mm over the cabinet edge; front door with operator plate, stop and start buttons; one cable from an elbow high on the left side; louver panel and filter box at the back.',
      basis: 'verified',
    },
    {
      doc: 'Garaventa Lift, Elvoron LU/LA elevator planning guide 37161-P-DP',
      where: 'page 21, machine room equipment',
      url: 'https://www.garaventalift.com/dsgn/LULA-Elevator-DP-Guide.pdf',
      fact: 'Hydraulic pump unit 30 in wide, 19.5 in deep, 66.25 in high: oil tank below, valves above it, controller box on top between two gusset plates.',
      basis: 'verified',
    },
    {
      doc: 'Universal Load Banks ULB-R250, 50 to 250 kW outdoor load bank, revision of August 2',
      where: 'page 1 photographs, page 2 drawing',
      url: 'https://globalpwr.com/wp-content/uploads/cut-sheets/gps-250kw-load-bank-brochure.pdf',
      fact: '36 x 43 x 56 in over the control box and handles; body 31 x 28 in on skid feet; resistive; rated NEMA 3R for permanent outdoor installation; hinged doors with lockable latches; screened air intakes low on the sides, hot air out through a stainless screen on top; screen, emergency stop and two switches on the control box, with its cord below.',
      basis: 'verified',
    },
    {
      doc: 'Universal Load Banks R1000 series outdoor load bank data sheet',
      where: 'pages 1 and 2',
      url: 'https://globalpwr.com/wp-content/uploads/cut-sheets/gps-1000kw-load-bank-data-sheet.pdf',
      fact: '46 x 58 x 85 in, NEMA 3R for outdoor use, power factor 1.0, gray RAL 7042, fork slots, lifting hooks, screen, emergency stop, power switch and load dump toggle, several units on one controller.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'Junction box sizes by amperes, mounting heights, relays by connected load, the connection of a unit on a roof as a box on a strut stand, free space round chargers and load banks.',
      basis: 'typical',
    },
  ],
};
