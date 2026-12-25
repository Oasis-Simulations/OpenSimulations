import { amps, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { factsOf, sourceOf, type Facts } from '../shared/critical/facts';
import { phasesOf, supplyWords } from '../ups/phases';
import { stsSize } from './sizes';

export interface StsProps extends Record<string, unknown> {
  facts: Facts;
  a: number | null;
  rating: string | null;
  phases: 1 | 3 | null;
  s1: string | null;
  s2: string | null;
  control: { x0: number; x1: number };
  breakers: { x0: number; x1: number };
  bays: { x0: number; x1: number }[];
  /** it may stand against a wall, so nothing opens at its back */
  closedBack: boolean;
  display: { x: number; y: number; w: number; h: number };
  /** outlet for air in the roof, middle and size; null for a cabinet that has fans there */
  exhaust: { x: number; z: number; w: number; d: number } | null;
}

/** Rows of the rating plate. What nobody gave has no row and no word. */
export function plateOf(p: StsProps): [string, string][] {
  const { facts } = p;
  const rows: [string, string][] = [];
  if (p.rating) rows.push(['Rating', p.rating]);
  if (facts.volts) rows.push(['Voltage', supplyWords(facts.volts, p.phases, facts.hz)]);
  if (p.s1) rows.push(['Source 1', p.s1]);
  if (p.s2) rows.push(['Source 2', p.s2]);
  if (facts.feeds) rows.push(['Feeds', facts.feeds]);
  return rows;
}

/** The nameplate on the door of the controls, `h` the height of the cabinet: narrower on the small ones. */
export const nameplateOf = ({ x0, x1 }: StsProps['control'], h: number) => ({ y: h - 0.17, w: Math.min(0.28, x1 - x0 - 0.12), h: 0.08 });

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node } = ctx.model.nodes.get(id)!;
  const a = node.rating?.a ?? null;
  const s = stsSize(a);
  const { w, h, d } = s;
  const control = { x0: -w / 2, x1: -w / 2 + s.control };
  const breakers = { x0: control.x1, x1: control.x1 + s.breakers };
  const bw = s.bays ? (w - s.control - s.breakers) / s.bays : 0;
  const bays = Array.from({ length: s.bays }, (_, i) => ({ x0: breakers.x1 + bw * i, x1: breakers.x1 + bw * (i + 1) }));
  const cx = (control.x0 + control.x1) / 2;
  const display = { x: cx, y: 1.5, w: 0.25, h: 0.16 };
  const props: StsProps = {
    facts: factsOf(ctx.model, id),
    a,
    rating: a ? amps(a) : null,
    phases: phasesOf(ctx.model, id),
    s1: sourceOf(ctx.model, id, 's1'),
    s2: sourceOf(ctx.model, id, 's2'),
    control,
    breakers,
    bays,
    closedBack: s.clearance.rear === 0,
    display,
    exhaust: s.exhaust && { x: -w / 2 + s.exhaust.left + s.exhaust.w / 2, z: -d / 2 + s.exhaust.rear + s.exhaust.d / 2, w: s.exhaust.w, d: s.exhaust.d },
  };
  const name = nameplateOf(control, h);
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
    { id, part: 'controller', center: [cx, display.y, d / 2 + 0.004], size: [display.w, display.h, 0.02] },
    { id, part: 'nameplate', center: [cx, name.y, d / 2 + 0.002], size: [name.w, name.h, 0.006] },
    { id, part: 'panel', center: [(breakers.x0 + breakers.x1) / 2, 1, d / 2 - 0.005], size: [breakers.x1 - breakers.x0, 1.7, 0.01] },
  ];
  // Two line ports with one id: source 1 first, then source 2.
  const step = Math.min(0.32, w * 0.3);
  const z = -d / 2 + 0.18;
  const ports: UnitPort[] = [
    { id, end: 'line', at: [-step, h, z], entry: 'top' },
    { id, end: 'line', at: [0, h, z], entry: 'top' },
    { id, end: 'load', at: [step, h, z], entry: 'top' },
  ];
  return { size: [w, h, d], parts, ports, props, rearAccess: s.rearAccess, clearance: s.clearance };
}

export const stsSpec: UnitSpec = {
  kind: 'sts',
  title: 'Static transfer switch',
  siting: 'floor',
  // the size table has the free space of each cabinet
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.457 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Vertiv Liebert STS2 100-1000 A user manual SL-20620, revision 17, September 2022',
      where: 'PDF page 127, table 15.4; PDF pages 22, 29 to 34 and 54',
      url: 'https://www.vertiv.com/4a1ded/globalassets/products/critical-power/battery-energy-storage-system-bess/testing-for-vertiv-dynaflex-battery-energy-storage-system/sl-20620_rev17_09-22_web.pdf',
      fact: '100 to 250 A: 762 x 813 x 1950 mm, 400 to 600 A: 965 x 813 x 1950, 800 and 1000 A: 2134 x 813 x 1950 (width, depth, height). Service from the front only, 914 mm; the rear may stand at a wall. Two input breakers, two bypass breakers, an output breaker, thyristor switches between them. Figures 7.1 and 7.2 (PDF pages 29 and 30), roof to scale: to 250 A an air outlet of 410 x 325 mm, 100 mm from the left side and 303 from the rear; to 600 A 506 x 392 mm, 152 and 282 mm. No fan can be seen there. Cable entry behind it, 238 and 228 mm deep.',
      basis: 'verified',
    },
    {
      doc: 'ABB SuperSwitch4 800-1200 A outline drawing 94-9200-00000011, revision C',
      where: 'sheet 1',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=94-9200-00000011&LanguageCode=en&DocumentPartId=&Action=Launch',
      fact: '46 x 34 x 77.25 in: 1168 x 864 x 1962 mm, drawn here with the 1981 mm of SS4D. Nothing free behind when the right side is open for service, else 36 in. Left door with a touch display, right door over two columns of three breakers: inputs, bypasses, loads. Narrower than the 2134 mm of the STS2; the compact cabinet is followed.',
      basis: 'verified',
    },
    {
      doc: 'ABB SuperSwitch4 800-1200 A technical data sheet TDS-STS-MK-0183, 2022',
      where: 'pages 5 and 9',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=TDS-STS-MK-0183&LanguageCode=en&DocumentPartId=&Action=Launch',
      fact: 'The same size. No emergency-off button on the unit as standard, only a contact for one elsewhere.',
      basis: 'verified',
    },
    {
      doc: 'ABB SuperSwitch4 200-2000 A installation manual 94-1100-00002850, revision G',
      where: 'PDF page 14, access and service clearance',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=94-1100-00002850&LanguageCode=en&DocumentPartId=&Action=Launch',
      fact: 'Front and side or front and rear access for service, 42 in at the front, at the side or rear, and above up to 1200 A; 60 in above for larger ones. A version for front access only exists.',
      basis: 'verified',
    },
    {
      doc: 'ABB SuperSwitch4 product brochure BRO-STS-MK-0073',
      where: 'page 11, dimensions',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=BRO-STS-MK-0073&LanguageCode=en&DocumentPartId=&Action=Launch',
      fact: '1600 A: 2286 x 914 x 2286 mm. 2000 A: 3048 x 1524 x 1956 mm, service from the front and the rear. 3000 and 4000 A: 4572 x 914 x 2286 mm (width, depth, height). 1600, 3000 and 4000 A have service from the front only. Forced air cooling, cables from the top or bottom.',
      basis: 'verified',
    },
    {
      doc: 'LayerZero Series 70 eSTS 2000 A 415/240 V 4-pole brochure, STS18',
      where: 'page 18',
      url: 'https://www.layerzero.com/wp-content/uploads/STS18_2000_A_240-415_V_4-Pole_eSTS.pdf',
      fact: 'The size table on this page is headed 800 A, 240/415 V, 4-pole: 88 x 84 x 48 in, 2235 high, 2134 wide, 1219 deep. It says nothing of a 2000 A cabinet and no size here rests on it.',
      basis: 'verified',
    },
    {
      doc: 'LayerZero Series 70 eSTS 1200 A outline 94MD402051, revision B, December 2010',
      where: 'sheets 1 to 4',
      url: 'https://web.archive.org/web/2024id_/http://layerzero.com/documentation/1200A-4000A_eSTS_Drawings.pdf',
      fact: '1200 A in 108 in (2743 mm) of width. Clearances: 42 in front, 4 in rear, 18 in above. Controls, heatsink, breaker and cable bays side by side. Two plain doors with the touch display on the left one, slide latches and pressed vents at the bottom; the breakers are behind the doors.',
      basis: 'verified',
    },
  ],
};
