import type { UnitContext, UnitSpec } from '@openline3d/core';
import { blocksOf, finishLineup, inOrder } from '../shared/lineup/arrange';
import { BOARD, BOARD_FRAMES, boardAmps, boardDepth, boardFaces, boardLanding, emptySection, pullSection, single, switchboardFeeders } from '../shared/lineup/board';
import { boardSpots } from '../shared/lineup/touch';

function resolve(ctx: UnitContext) {
  const blocks = blocksOf(ctx, BOARD_FRAMES, { source: 1200, feeder: 250 });
  const all = blocks.flatMap((b) => [...b.sources, ...b.feeders, ...b.ties]);
  const total = boardAmps(ctx, all);
  const sections = inOrder(blocks, (b) => {
    const sources = b.sources.flatMap((d) => {
      const pull = pullSection(ctx.model, d, b.bus);
      return [...(pull ? [pull] : []), single(d, d.role === 'generator' ? 'generator' : 'main', 'metering', b.bus)];
    });
    if (b.mirrored) sources.reverse();
    const feeders = switchboardFeeders(b.feeders, b.bus, total);
    const ties = b.ties.map((d) => single(d, 'tie', 'instrument', b.bus));
    return { sources, feeders: sources.length || feeders.length || ties.length ? feeders : [emptySection(b.bus)], ties };
  });
  const depth = boardDepth(
    total,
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
    spots: boardSpots,
  });
}

const SOURCE = {
  qed: 'Schneider Electric catalog 2700CT1101, QED-2 switchboards',
  siemens: 'Siemens Canada, Power Product Catalogue, section 11, switchboards',
};
const QED_URL = 'https://media.distributordatasolutions.com/schneider_synd/2023q1/documents/3ec11ffaa483c317fee9fe851a4472117ace727c.pdf';

export const switchboardSpec: UnitSpec = {
  kind: 'switchboard',
  title: 'Switchboard',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: SOURCE.qed,
      where: 'p. 17, 18 and 24',
      url: QED_URL,
      fact: 'Height 91.50 in including a 1.5 in floor sill. Molded case mains to 2500 A go into a board 24 in deep. Power breakers need 36 in when stationary and 48 in when drawout.',
      basis: 'verified',
    },
    {
      doc: SOURCE.qed,
      where: 'p. 20 and 22',
      url: QED_URL,
      fact: 'Section with one individually mounted breaker: 30 in wide at 800 to 1200 A, 36 in to 3000 A, 42 in at 4000 A, 48 in at 5000 A.',
      basis: 'verified',
    },
    {
      doc: SOURCE.qed,
      where: 'p. 19 and 24, stacked devices and stacked mains',
      url: QED_URL,
      fact: 'Breakers one above the other: 1200 over 1200 A in a 30 in section; in 36 in, 1200 over 2500 A or 2000 over 2000 A of the same molded case frame, or 2000 over 2000 A of power breakers. Different device types are never stacked. The bus of such a section ends at 4000 A.',
      basis: 'verified',
    },
    {
      doc: SOURCE.qed,
      where: 'p. 23 and 24',
      url: QED_URL,
      fact: 'Group-mounted sections are 36 in wide with 72 in of mounting space. Mounting heights: 4.5 in to 250 A, 6 in at 400 A, 7.5 in at 600 A, 9 in at 800 and 1200 A.',
      basis: 'verified',
    },
    { doc: SOURCE.qed, where: 'p. 20', url: QED_URL, fact: 'Pull sections for underground service: 42 in wide at 1600 to 2000 A, 48 in at 2500 to 4000 A.', basis: 'verified' },
    {
      doc: SOURCE.siemens,
      where: 'p. 11-2 to 11-9',
      fact: 'Board 90 in high, sections 32 and 38 in wide. Meter compartment above the main, vented covers top and bottom, covers over the wiring gutters on both sides of the breaker column.',
      basis: 'verified',
    },
    {
      doc: 'Schneider Electric data sheet RJF36250CU63AE1, 2500 A molded case breaker',
      url: 'https://media.distributordatasolutions.com/schneider_synd/2023q1/documents/2998711aa7bf5a823292ee3e586fdd53b7ab91bc.pdf',
      fact: 'A molded case breaker with a toggle in the 2500 A frame, so breakers of 1600 to 2500 A have that face.',
      basis: 'verified',
    },
    {
      doc: 'Siemens switchboard instruction and installation guide 11-A-1077-01 Rev. 3',
      where: '4.1, location',
      fact: 'Mains, branches, ground and neutral of a front accessible board can be reached and maintained from the front, so the board needs no free space behind it.',
      basis: 'verified',
    },
    { doc: 'UL 891', fact: 'Name of the class: dead-front switchboards.', basis: 'typical' },
  ],
};
