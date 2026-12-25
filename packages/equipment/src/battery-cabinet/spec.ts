import { SWITCHING, amps, volts, type Model, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { feeds } from '../shared/feeds';
import { waysOf } from '../ups/banks';

export interface BreakerSlot {
  id: string;
  tag: string;
  /** trip or frame amps from the document */
  a: number | null;
  rating: string | null;
  x: number;
  y: number;
  /** scale of the breaker and its plates, below 1 when many share a door */
  k: number;
}
export interface BatteryProps extends Record<string, unknown> {
  tag: string;
  name: string | null;
  volts: string | null;
  feeds: string;
  lithium: boolean;
  /** cabinet width and how many stand side by side */
  cw: number;
  count: number;
  breakers: BreakerSlot[];
  /** the UPS this battery supports */
  ups: string | null;
  /** the breakers on every way between them */
  ways: (readonly string[])[];
  display: { x: number; y: number; w: number; h: number };
}

/** The lead-acid cabinet blows its air out at the back, the lithium cabinet has no fans. */
const VRLA = { w: 0.819, h: 1.88, d: 1.067, clearance: { front: 0.914, rear: 0.203, side: 0, top: 0.457 } };
const LITHIUM = { w: 0.6, h: 2, d: 0.75, clearance: { front: 0.914, rear: 0.0254, side: 0, top: 0.457 } };
const MOST = 12;

/** The first UPS downstream, past any breaker or DC bus. */
function upsOf(model: Model, id: string, seen = new Set<string>()): string | null {
  for (const e of model.outgoing.get(id) ?? []) {
    const t = model.nodes.get(e.to)!.node.type;
    if (t === 'ups') return e.to;
    if ((!SWITCHING.has(t) && t !== 'bus') || seen.has(e.to)) continue;
    seen.add(e.to);
    const up = upsOf(model, e.to, seen);
    if (up) return up;
  }
  return null;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, tag } = ctx.model.nodes.get(id)!;
  const lithium = /lith|li-?ion|lfp|nmc/i.test(String(node.params?.chemistry ?? ''));
  const { w: cw, h, d, clearance } = lithium ? LITHIUM : VRLA;
  const asked = Number(node.params?.cabinets);
  const ids = ctx.ids.slice(1);
  const count = Math.min(MOST, Math.max(1, Number.isFinite(asked) ? Math.round(asked) : 1));
  const w = cw * count;
  const cx = (i: number) => -w / 2 + cw * (i + 0.5);

  // one breaker sits in the first cabinet; string breakers are shared out, one door after another
  const per = Math.ceil(ids.length / count);
  const pitch = Math.min(0.52, 0.86 / Math.max(1, per));
  const k = Math.min(1, pitch / 0.5);
  const breakers = ids.map((b, i): BreakerSlot => {
    const n = ctx.model.nodes.get(b)!;
    const a = n.node.rating?.a ?? n.node.rating?.frameA ?? null;
    return { id: b, tag: n.tag, a, rating: a ? amps(a) : null, x: cx(i % count), y: 1.03 - pitch * Math.floor(i / count), k };
  });
  const display = { x: cx(0), y: 1.5, w: 0.22, h: 0.14 };
  const ups = upsOf(ctx.model, id);
  const props: BatteryProps = {
    tag,
    name: node.name ?? null,
    volts: node.rating?.v ? `${volts(node.rating.v)} DC` : null,
    feeds: feeds(ctx.model, id, ids),
    lithium,
    cw,
    count,
    breakers,
    ups,
    ways: (ups && waysOf(ctx.model, ups).get(id)) || [],
    display,
  };
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
    { id, part: 'controller', center: [display.x, display.y, d / 2 + 0.004], size: [display.w, display.h, 0.02] },
    ...breakers.map((b): PartBox => ({ id: b.id, part: 'cell', center: [b.x, b.y, d / 2 + 0.01], size: [0.3 * k, 0.46 * k, 0.06] })),
  ];
  // The DC conductors leave the first cabinet. Battery and breakers share its gland plate.
  const step = Math.min(0.13, (cw - 0.24) / Math.max(1, ctx.ids.length * 2 - 1));
  const x0 = cx(0) - (step * (ctx.ids.length * 2 - 1)) / 2;
  const ports = ctx.ids.flatMap((n, i): UnitPort[] => [
    { id: n, end: 'line', at: [x0 + step * i * 2, h, -d / 2 + 0.2], entry: 'top' },
    { id: n, end: 'load', at: [x0 + step * (i * 2 + 1), h, -d / 2 + 0.2], entry: 'top' },
  ]);
  return { size: [w, h, d], parts, ports, props, clearance };
}

export const batteryCabinetSpec: UnitSpec = {
  kind: 'battery-cabinet',
  title: 'Battery cabinets',
  siting: 'floor',
  clearance: VRLA.clearance,
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Eaton 93PM integrated battery cabinet IBC-L and IBC-LH installation manual 164000228, revision 11',
      where: 'PDF page 24, table 5; pages 25 to 29, figures 4 to 8; pages 39 and 40, figures 12 and 13',
      url: 'https://automotive.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-93pm-ups/manuals/eaton-93pm-ibc-l-ibc-lh-P-1640000228.pdf',
      fact: 'Lead-acid cabinet 819 wide, 1067 deep with its door, 1880 high. Closed front door with one handle at the left. The air leaves through openings of 729 x 149 mm at the top of the rear: 203 mm free behind, 914 in front. The breaker is behind the door at about knee height, read off the figure.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv EnergyCore Lithium 5 installation and operation manual SL-71251, revision D, January 2026',
      where: 'PDF page 69, appendix D; page 14; page 40, table 5.1; page 43 and figure 5.3',
      url: 'https://www.vertiv.com/4a9af1/globalassets/products/critical-power/uninterruptible-power-supplies-ups/vertiv-energycore-lithium-ion-battery-cabinet/vertiv-energycore-lithium-ion-battery-cabinet-installation-and-operation-manual-sl-71251.pdf',
      fact: 'Lithium iron phosphate cabinet 600 x 750 x 2000 mm (width, depth, height), convective cooling without fans, louvres in the side panels, at most 12 in parallel. 25 mm free behind, 457 above, 914 in front, never back to back. A touch display on the door is an option and shows all connected cabinets.',
      basis: 'verified',
    },
    {
      doc: 'NFPA 70 (NEC) 480.7(F), 2020 and 2023',
      where: 'section 480.7(F)',
      url: 'https://www.electricallicenserenewal.com/Electrical-Continuing-Education-Courses/NEC-Content.php?sectionID=655',
      fact: 'The battery disconnect is marked in the field, among others with the nominal voltage, the available fault current and the date of that calculation. The site study supplies these, so the model leaves them to the site.',
      basis: 'verified',
    },
    {
      doc: 'International Fire Code 1207.5.1 as adopted in WAC 51-54A-1207',
      where: 'section 1207.5.1',
      url: 'https://lawfilesext.leg.wa.gov/law/WACArchive/2023/htm/WAC%20%2051%20%20TITLE/WAC%20%2051%20-%2054A%20CHAPTER/WAC%20%2051%20-%2054A-1207.htm',
      fact: 'Groups of up to 50 kWh stand 914 mm apart and from walls unless large-scale fire tests allow less. Cabinets here stand side by side, as listed lineups do.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'The breaker handle comes through the door at a height that a hand reaches, so that its position can be read with the door shut. Many cabinets keep the breaker behind the door, and lower.',
      basis: 'typical',
    },
  ],
};
