import type { UnitContext, UnitSpec } from '@openline3d/core';
import { blankCell, blocksOf, chunk, finishLineup, inOrder, type PlannedSection } from '../shared/lineup/arrange';
import { BOARD, BOARD_FRAMES, boardAmps, boardDepth, boardFaces, boardLanding, stacked, switchboardFeeders } from '../shared/lineup/board';

/** Share of the mounting space that the diagram takes above two breakers. */
const PANEL = 0.36;

function resolve(ctx: UnitContext) {
  const blocks = blocksOf(ctx, BOARD_FRAMES, { source: 1200, feeder: 250 });
  const all = blocks.flatMap((b) => [...b.sources, ...b.feeders, ...b.ties]);
  const amps = boardAmps(ctx, all);
  let shown = false;
  /** the first of these panels carries the diagram, the others stay plain */
  const panel = () => {
    const use = shown ? ('blank' as const) : ('instrument' as const);
    shown = true;
    return { use, share: PANEL };
  };
  const sections = inOrder(blocks, (b) => {
    const sources: PlannedSection[] = chunk(b.sources, 2).map((g) => stacked(g, g.some((d) => d.role === 'generator') ? 'generator' : 'main', b.bus, panel()));
    const ties = chunk(b.ties, 2).map((g) => stacked(g, 'tie', b.bus, panel()));
    if (!shown) sources.push(stacked([], 'metering', b.bus, panel()));
    return { sources, feeders: switchboardFeeders(b.feeders, b.bus, amps), ties };
  });
  // the diagram goes to the leftmost panel, whatever block that belongs to
  const first = sections.find((s) => s.cells[0]!.id === null && (s.use === 'main' || s.use === 'generator' || s.use === 'tie' || s.use === 'metering'));
  for (const s of sections) {
    const top = s.cells[0]!;
    if (top.use === 'instrument' || s === first) s.cells[0] = blankCell(top.y0, top.y1, s === first ? 'instrument' : 'blank');
  }
  const depth = boardDepth(
    amps,
    all.some((d) => d.drawout),
  );
  return finishLineup(ctx, sections, {
    height: BOARD.h,
    depth,
    base: BOARD.base,
    topBand: BOARD.top,
    trim: BOARD.trim,
    faces: boardFaces(sections, all),
    landing: boardLanding(depth),
    extra: { foot: BOARD.foot },
  });
}

export const bypassCabinetSpec: UnitSpec = {
  kind: 'bypass-cabinet',
  title: 'Maintenance bypass cabinet',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0.305, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Schneider Electric Galaxy VL maintenance bypass cabinet, installation manual 990-91376G-001, October 2026',
      where: 'PDF page 17 for the size, PDF page 55 for the labels',
      url: 'https://download.schneider-electric.com/files?p_Doc_Ref=990-91376_EN',
      fact: '500 mm wide, 1970 mm high, 847 mm deep. The front carries a printed diagram of its breakers and one lamp for each breaker. The breakers stand one above the other, each in its own opening.',
      basis: 'verified',
    },
    {
      doc: 'ABB DPA 500 external maintenance bypass cabinet to 480 V and 500 kW, user manual 94-1100-00002852, September 2021',
      where: 'page 8 for the space behind, page 15 and figure 5-1 for the size, pages 15 and 16 for the key interlock',
      url: 'https://search.abb.com/library/Download.aspx?DocumentID=94-1100-00002852&LanguageCode=en&DocumentPartId=&Action=Launch',
      fact: '19.5 in wide, 36 in deep and 77.75 in high for one UPS of 500 kW or less. At least 12 in (305 mm) free behind for ventilation, vents in the front and the rear. Molded case breakers one above the other. Key interlocks on the bypass breaker and on the isolation breaker, with one key for both. Key locks are drawn only where the document has an interlock. A bypass board that also feeds loads is built like a switchboard, and this unit follows the switchboard sizes.',
      basis: 'verified',
    },
    {
      doc: 'Schneider Electric catalog 2700CT1101, Power-Style QED-2 switchboards, February 2012',
      where: 'pages 17 and 20 to 25',
      url: 'https://media.distributordatasolutions.com/schneider_synd/2023q1/documents/3ec11ffaa483c317fee9fe851a4472117ace727c.pdf',
      fact: 'Section widths, height, depth by amps and mounting heights.',
      basis: 'verified',
    },
    {
      doc: 'Siemens Canada Limited, Power Product Catalogue, section 11, switchboards, file of May 2025',
      where: 'pages 11-2 to 11-9. Read in a copy that has no lasting address, so nothing rests on it alone',
      fact: 'Gutter covers beside the breakers, vented covers, blank covers and unit spaces from 3.75 to 10 in.',
      basis: 'typical',
    },
  ],
};
