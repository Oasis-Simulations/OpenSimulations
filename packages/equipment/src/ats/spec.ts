import { amps, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { factsOf, sourceOf, type Facts } from '../shared/critical/facts';
import { phasesOf, supplyWords } from '../ups/phases';
import { atsSize, DEEP, nameplateY, type AtsSize } from './sizes';

/** Door-mounted controller: display on top, lamps and switches below. */
export const CONTROLLER = { w: 0.3, h: 0.37, screen: { w: 0.25, h: 0.135, y: 0.092 } } as const;
/** Steel channel between a wall enclosure and the wall. */
export const STRUT = 0.041;

export interface AtsProps extends Record<string, unknown> {
  facts: Facts;
  rating: string | null;
  transition: 'open' | 'closed' | null;
  bypassIsolation: boolean;
  phases: 1 | 3 | null;
  mount: AtsSize['mount'];
  /** floor to the bottom of the enclosure */
  y0: number;
  sections: { use: AtsSize['sections'][number]['use']; x0: number; x1: number }[];
  normal: string | null;
  emergency: string | null;
  controller: { x: number; y: number };
}

/** Rows of the rating plate. What nobody gave has no row and no word. */
export function plateOf(p: AtsProps): [string, string][] {
  const { facts } = p;
  const rows: [string, string][] = [];
  if (p.rating) rows.push(['Rating', p.rating]);
  if (facts.volts) rows.push(['Voltage', supplyWords(facts.volts, p.phases, facts.hz)]);
  if (p.transition) rows.push(['Transition', p.transition === 'closed' ? 'Closed' : 'Open']);
  if (p.normal) rows.push(['Normal from', p.normal]);
  if (p.emergency) rows.push(['Emergency from', p.emergency]);
  if (facts.feeds) rows.push(['Feeds', facts.feeds]);
  return rows;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node } = ctx.model.nodes.get(id)!;
  const r = node.rating;
  const bypassIsolation = node.params?.bypassIsolation === true;
  const s = atsSize(r?.a ?? r?.frameA ?? null, bypassIsolation, r?.poles ?? null);
  // the controller of a wall enclosure ends up at eye height
  const y0 = s.mount === 'wall' ? Math.max(0.5, 1.92 - s.h) : 0;
  const h = y0 + s.h;
  const d = s.d + (s.mount === 'wall' ? STRUT : 0);
  let x = -s.w / 2;
  const sections = s.sections.map((k) => ({ use: k.use, x0: x, x1: (x += k.w) }));
  const t = sections[0]!;
  const cx = (t.x0 + t.x1) / 2;
  const controller = { x: cx, y: s.mount === 'wall' ? h - Math.min(0.42, s.h * 0.47) : Math.min(1.5, h - 0.44) };
  const props: AtsProps = {
    facts: factsOf(ctx.model, id),
    rating: r?.a ? [amps(r.a), r.poles && `${r.poles} pole`].filter(Boolean).join(', ') : null,
    transition: node.params?.transition === 'closed' ? 'closed' : node.params?.transition === 'open' ? 'open' : null,
    bypassIsolation,
    phases: phasesOf(ctx.model, id),
    mount: s.mount,
    y0,
    sections,
    normal: sourceOf(ctx.model, id, 'normal'),
    emergency: sourceOf(ctx.model, id, 'emergency'),
    controller,
  };
  const zf = d / 2;
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, y0 + s.h / 2, 0], size: [s.w, s.h, d] },
    { id, part: 'controller', center: [controller.x, controller.y, zf + 0.004], size: [CONTROLLER.w, CONTROLLER.h, 0.03] },
    { id, part: 'nameplate', center: [cx, nameplateY(s.mount, h, d), zf + 0.002], size: [0.3, 0.09, 0.006] },
  ];
  // Two line ports with one id: normal first, then emergency. The load leaves between and behind them.
  const deep = s.d >= DEEP;
  const pz = s.mount === 'wall' ? 0 : deep ? -d / 2 + 0.3 : -d / 2 + 0.17;
  const step = Math.min(s.w * 0.28, 0.34);
  const ports: UnitPort[] = [
    { id, end: 'line', at: [-step, h, pz], entry: 'top' },
    { id, end: 'line', at: [step, h, pz], entry: 'top' },
    { id, end: 'load', at: [0, h, deep ? pz - 0.12 : pz], entry: 'top' },
  ];
  return {
    size: [s.w, h, d],
    parts,
    ports,
    props,
    siting: s.mount,
    // the cable lugs of the deep frames are behind bolted covers at the rear
    ...(deep ? { rearAccess: true, clearance: { front: 1.07, rear: 0.914, side: 0, top: 0.3 } } : {}),
  };
}

export const atsSpec: UnitSpec = {
  kind: 'ats',
  title: 'Automatic transfer switch',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'ABB Zenith ZTS transfer switch manual 1SCC303039M0201 rev. A, 10 June 2021',
      where: 'pages 96 to 98',
      fact: 'Type 1 enclosures: 200 A 610 x 813 x 305, 400 A 610 x 1168 x 356, 600 A 711 x 1473 x 495, 1200 A 1016 x 1880 x 495 mm (width, height, depth). Up to 400 A hang on a wall, larger ones stand on the floor. Page 96 prints 58 in as 1372 mm for the 600 A enclosure; the inch value is followed. With four poles: 260 A 610 x 1168 x 356, 400 A 711 x 1473 x 495 mm.',
      basis: 'verified',
    },
    {
      doc: 'Eaton design guide DG140003EN, power frame transfer switches',
      where: 'pages 5 and 18 to 20',
      fact: '200 to 2000 A 813 wide, to 3200 A 1118, to 5000 A 2184, all 2286 high. Fixed units are 1219 deep to 3200 A. Bypass isolation: 1626 wide to 3200 A and 3480 above, 1524 deep. Page 5: bolted rear panels give access to the cable lugs, a side cabinet for front access is an option.',
      basis: 'verified',
    },
    {
      doc: 'Generac PSTS transfer switch data sheets 0192550SBY and 0192640SBY',
      where: 'pages 4 and 5',
      fact: 'A second maker with the same footprints: 813 and 1118 x 2286 x 1219, bypass isolation 1626 x 2286 x 1524 mm.',
      basis: 'verified',
    },
    {
      doc: 'ASCO outline drawing 1663543-001, automatic transfer and bypass isolation switch, 1000 to 2000 A',
      where: 'front, side, rear and top views',
      fact: '965 x 2311 x 1524 mm: another form of bypass isolation switch, narrower than the one drawn here. Louvre bands at the top and bottom, controller on the door, vented rear covers, conduit area in the roof at the rear.',
      basis: 'verified',
    },
    {
      doc: 'ASCO Group G controller guide 381333-400 N',
      where: 'pages 16, 36 and 39',
      fact: 'The controller lives from the two sources. With a reserve supply it stays on for about three minutes after both are lost.',
      basis: 'verified',
    },
    {
      doc: 'Eaton design guide CA140004EN, transfer switch controllers',
      where: 'table 25.4-8',
      fact: 'A color screen controller is 170.7 x 260.4 mm. The panel here is larger, because it carries the lamps and buttons as well.',
      basis: 'verified',
    },
    { doc: 'UL 1008', where: 'cited on pages 2 and 3 of DG140003EN', fact: 'The listing standard of transfer switches.', basis: 'verified' },
    {
      doc: 'Common practice',
      fact: 'Lamp colours: white for a source that is available, green and red for the switch on normal and on emergency, amber for engine start. Makers differ.',
      basis: 'typical',
    },
    {
      doc: 'Common practice',
      fact: 'A wall enclosure hangs on two lengths of steel channel, which keep its back off the wall.',
      basis: 'typical',
    },
  ],
};
