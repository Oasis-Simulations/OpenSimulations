/**
 * Sections of front-connected boards, shared by the switchboard and the bypass cabinet: a large
 * breaker in its own compartment, or molded case breakers stacked by mounting height.
 */
import { MV_LIMIT, type Cell, type Model, type ResolvedUnit, type UnitContext } from '@openline3d/core';
import { blankCell, busAmps, deviceCell, finishLineup, inch, type Device, type Face, type FinishOptions, type PlannedSection } from './arrange';
import { caseFor } from './mounting';

export const BOARD_FRAMES = [125, 250, 400, 600, 800, 1200, 1600, 2000, 2500, 3000, 4000, 5000] as const;
/**
 * Height with the sill, and the vented covers above and below the 72 in of mounting space. The cover
 * on top is the higher one, so that the handle of the uppermost breaker stays below 6 ft 7 in.
 */
export const BOARD = { h: inch(91.5), base: inch(1.5), top: inch(12), foot: inch(6), trim: inch(0.75) } as const;
const Y0 = BOARD.base + BOARD.foot;
const Y1 = BOARD.h - BOARD.top;
const SPACE = Y1 - Y0;
const GROUP_W = inch(36);

/** Molded case mains go to this frame; above it only power breakers are made. */
const MOLDED = 2500;
/** Width of a section with one large breaker. A power breaker starts at 36 in, whatever its frame. */
export const boardWidth = (frame: number, power = false) => inch(frame <= 1200 && !power ? 30 : frame <= 3000 ? 36 : frame <= 4000 ? 42 : 48);
/** Width of the section where service conductors turn into the board. */
const pullWidth = (frame: number) => inch(frame <= 800 ? 30 : frame <= 1200 ? 36 : frame <= 2000 ? 42 : 48);
/** Depth by the ampacity of the board. A breaker that racks out needs the deep one at any size. */
export const boardDepth = (a: number, drawout = false) => inch(drawout ? 48 : a <= 2500 ? 24 : a <= 3000 ? 36 : 48);
/** A power breaker with stored energy: every one above the molded case frames, and every one that racks out. */
const isPower = (d: Device) => d.drawout || d.frame > MOLDED;

/** Compartment heights from the top down, scaled to the mounting space. */
const stack = (parts: readonly number[]): [number, number][] => {
  const k = SPACE / parts.reduce((s, p) => s + p, 0);
  let y = Y1;
  return parts.map((p) => {
    const y1 = y;
    y -= p * k;
    return [y, y1];
  });
};

/** A breaker in the middle, instruments above it, a cover below. */
export function single(d: Device, use: PlannedSection['use'], top: Cell['use'], bus: string | null): PlannedSection {
  if (!d.switching) return { use, width: GROUP_W, bus, cells: [deviceCell(d, Y0, Y1)] };
  const [a, b, c] = stack([22, 28, 22]);
  return { use, width: boardWidth(d.frame, isPower(d)), bus, cells: [blankCell(...a!, top), deviceCell(d, ...b!), blankCell(...c!)] };
}
/** Breakers one above the other, each in its own compartment, with an optional panel above them. */
export function stacked(ds: readonly Device[], use: PlannedSection['use'], bus: string | null, panel?: { use: Cell['use']; share: number }): PlannedSection {
  const rows = stack([...(panel ? [panel.share] : []), ...[0, 1].map(() => (panel ? (1 - panel.share) / 2 : 0.5))]);
  const cells: Cell[] = [];
  if (panel) cells.push(blankCell(...rows.shift()!, panel.use));
  rows.forEach((r, i) => cells.push(ds[i] ? deviceCell(ds[i]!, ...r) : blankCell(...r)));
  return { use, width: Math.max(GROUP_W, ...ds.map((d) => boardWidth(d.frame, isPower(d)))), bus, cells };
}
/** Molded case breakers in document order from the top, as many as the mounting space holds. */
export function grouped(ds: readonly Device[], bus: string | null): PlannedSection[] {
  const out: PlannedSection[] = [];
  let cells: Cell[] = [];
  let y = Y1;
  const close = () => {
    if (y - Y0 > 1e-6) cells.push(blankCell(Y0, y));
    out.push({ use: 'feeder', width: GROUP_W, bus, cells });
    cells = [];
    y = Y1;
  };
  for (const d of ds) {
    const h = caseFor(d.frame).row;
    if (y - h < Y0 - 1e-6) close();
    cells.push(deviceCell(d, y - h, y));
    y -= h;
  }
  if (cells.length) close();
  return out;
}
export const emptySection = (bus: string | null): PlannedSection => ({ use: 'blank', width: GROUP_W, bus, cells: [blankCell(Y0, Y1)] });

/**
 * A pull section, for a service of 1600 A or more that comes straight from a utility or its transformer.
 * The catalog has them from 400 A; below 1600 A the few cables turn in the main section here.
 */
export function pullSection(model: Model, d: Device, bus: string | null): PlannedSection | null {
  if (d.frame < 1600 || d.role !== 'main') return null;
  const service = model.incoming.get(d.id)!.some(({ from }) => {
    const n = model.nodes.get(from)!;
    return n.node.type === 'utility' || (n.node.type === 'transformer' && n.vLine > MV_LIMIT);
  });
  return service ? { use: 'transition', width: pullWidth(d.frame), bus, cells: [blankCell(Y0, Y1, 'cable')], lineOf: d.id } : null;
}

/**
 * Feeders of a switchboard, by the stacking table of the catalog: two molded case breakers of 1600 or
 * 2000 A one above the other, or two drawout breakers of 2000 A or less, and never one of each. Every
 * larger one has a section of its own, and so has each large one on a bus above 4000 A.
 */
export function switchboardFeeders(feeders: readonly Device[], bus: string | null, boardA: number): PlannedSection[] {
  const other = feeders.filter((d) => !d.switching);
  const large = feeders.filter((d) => d.switching && (d.frame > 1200 || isPower(d)));
  const small = feeders.filter((d) => d.switching && !large.includes(d));
  const out: PlannedSection[] = [];
  const done = new Set<Device>();
  for (const d of large) {
    if (done.has(d)) continue;
    done.add(d);
    const mate = d.frame <= 2000 && boardA <= 4000 ? large.find((x) => !done.has(x) && x.frame <= 2000 && x.drawout === d.drawout) : undefined;
    if (mate) done.add(mate);
    out.push(mate ? stacked([d, mate], 'feeder', bus) : single(d, 'feeder', 'blank', bus));
  }
  return [...out, ...grouped(small, bus), ...other.map((d) => single(d, 'feeder', 'blank', bus))];
}

/** The front each device gets, read back from where it was put. */
export function boardFaces(sections: readonly PlannedSection[], all: readonly Device[]): Record<string, Face> {
  const by = new Map(all.map((d) => [d.id, d]));
  const out: Record<string, Face> = {};
  for (const s of sections)
    for (const c of s.cells) {
      const d = c.id ? by.get(c.id) : undefined;
      if (!d) continue;
      out[d.id] = !d.switching ? 'other' : d.drawout ? 'drawout' : isPower(d) ? 'fixed' : c.y1 - c.y0 > 0.3 ? 'mccb-large' : 'mccb';
    }
  return out;
}
export const boardAmps = (ctx: UnitContext, all: readonly Device[]) => Math.max(busAmps(ctx), ...all.filter((d) => d.switching).map((d) => d.frame), 0);
/** Where cables land from above, scaled to the depth of the board. */
export const boardLanding = (d: number) => ({ load: d * 0.22, line: d * 0.48, bus: d * 0.7 });

/** Sections to a board with the frame that both kinds have. */
export function finishBoard(ctx: UnitContext, sections: readonly PlannedSection[], all: readonly Device[], amps: number, spots?: FinishOptions['spots']): ResolvedUnit {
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
    spots,
  });
}
