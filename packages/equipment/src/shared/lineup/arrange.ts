/**
 * How devices become sections. Pure data: the room compiler and the tests read this without three.js.
 *
 * Left to right, seen from the front: sources of bus 1, feeders of bus 1, tie, feeders of bus 2,
 * sources of bus 2. That is how main-tie-main lineups are drawn in the application guides the
 * specs cite.
 */
import {
  amps,
  isDrawout,
  MV_LIMIT,
  SWITCHING,
  volts,
  type Cell,
  type Model,
  type OneLineNode,
  type PartBox,
  type ResolvedUnit,
  type Section,
  type UnitContext,
  type UnitPort,
  type V3,
} from '@openline3d/core';
import { inch } from '../resolve';
import type { Spots } from './touch';

export interface Device {
  id: string;
  role: OneLineNode['role'];
  /** frame size, rounded up to a standard frame */
  frame: number;
  /** false for something that is not a breaker or switch, such as a transformer inside the lineup */
  switching: boolean;
  /** the breaker racks out */
  drawout: boolean;
}

/** The devices of one bus. */
export interface Block {
  bus: string | null;
  sources: Device[];
  feeders: Device[];
  /** ties to the next bus, or to another lineup */
  ties: Device[];
  /** drawn right to left, so that the sources end up at the end of the lineup */
  mirrored: boolean;
}

/** How the front of a device looks. Each unit says which ones it uses. */
export type Face = 'drawout' | 'fixed' | 'mccb' | 'mccb-large' | 'vacuum' | 'bucket' | 'feeder-bucket' | 'other';

export interface PlannedSection {
  use: Section['use'];
  width: number;
  /** top to bottom */
  cells: Cell[];
  bus: string | null;
  /** depth, when it is less than the depth of the lineup. All fronts stand in one plane. */
  depth?: number;
  /** a device of another section whose line conductors land in this one, as in a pull section */
  lineOf?: string;
}

/** What the 3D model needs besides the sections. Everything here is plain data. */
export interface LineupProps extends Record<string, unknown> {
  faces: Record<string, Face>;
  /** left edge of each section, in the unit's frame */
  xs: number[];
  /** height of the base channel */
  base: number;
  /** height of the band above the top cells, up to the roof */
  topBand: number;
  /** thickness of the end panels */
  trim: number;
  buses: { id: string; x0: number; x1: number }[];
  /** depth of each section; left out when all have the depth of the lineup */
  depths?: number[];
}
export const lineupProps = (u: Pick<ResolvedUnit, 'props'>): LineupProps => u.props as LineupProps;

/** The smallest standard frame that carries `a`. */
export const frameFor = (a: number, frames: readonly number[]) => frames.find((f) => f >= a) ?? frames[frames.length - 1]!;

/** The assembly rating, or the largest rating of its buses. 0 when the document has none. */
export function busAmps(ctx: UnitContext): number {
  const own = ctx.ids.map((id) => ctx.model.nodes.get(id)!.node).filter((n) => n.type === 'bus' || n.type === 'panel');
  return Math.max(ctx.assembly?.rating?.a ?? 0, ...own.map((n) => n.rating?.a ?? 0), 0);
}
export function unitVolts(ctx: UnitContext): number {
  return ctx.assembly?.volts || ctx.model.nodes.get(ctx.ids[0]!)?.vLine || 0;
}

/** Sort the devices of a lineup by bus and by job. */
export function blocksOf(ctx: UnitContext, frames: readonly number[], defaults: { source: number; feeder: number }): Block[] {
  const { model } = ctx;
  const node = (id: string) => model.nodes.get(id)!.node;
  const buses = ctx.ids.filter((id) => node(id).type === 'bus');
  const inHere = new Set(ctx.ids);
  /** the buses of this lineup a device touches, directly or through another device of the lineup */
  const reach = (id: string, dir: 'incoming' | 'outgoing'): string[] => {
    const out: string[] = [];
    const seen = new Set([id]);
    const walk = (x: string) => {
      for (const e of model[dir].get(x)!) {
        const y = dir === 'incoming' ? e.from : e.to;
        if (!inHere.has(y) || seen.has(y)) continue;
        seen.add(y);
        if (node(y).type === 'bus') out.push(y);
        else walk(y);
      }
    };
    walk(id);
    return out;
  };
  const blocks: Block[] = (buses.length ? buses : [null]).map((bus) => ({ bus, sources: [], feeders: [], ties: [], mirrored: false }));
  if (blocks.length > 1) blocks[blocks.length - 1]!.mirrored = true;
  const total = busAmps(ctx);
  for (const id of ctx.ids) {
    const n = node(id);
    if (n.type === 'bus') continue;
    const role = model.nodes.get(id)!.role ?? undefined;
    const isSource = role === 'main' || role === 'generator' || role === 'isolation' || role === 'bypass';
    const up = reach(id, 'incoming');
    const down = reach(id, 'outgoing');
    const found = (isSource ? [...down, ...up] : [...up, ...down]).map((b) => buses.indexOf(b)).filter((i) => i >= 0);
    // a tie belongs to the lower-numbered of its two buses and stands at that block's inner end
    const at = blocks[found.length ? (role === 'tie' ? Math.min(...found) : found[0]!) : 0]!;
    const a = n.rating?.frameA ?? n.rating?.a ?? (isSource || role === 'tie' ? total || defaults.source : defaults.feeder);
    const d: Device = { id, role, frame: frameFor(a, frames), switching: SWITCHING.has(n.type), drawout: isDrawout(model, id) };
    (role === 'tie' ? at.ties : isSource ? at.sources : at.feeders).push(d);
  }
  return blocks;
}

/** Split `items` into groups of at most `size`, as even as a shop drawing would make them: full ones first. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Put the sections of every block in lineup order. */
export function inOrder(blocks: readonly Block[], sectionsOf: (b: Block) => { sources: PlannedSection[]; feeders: PlannedSection[]; ties: PlannedSection[] }): PlannedSection[] {
  return blocks.flatMap((b) => {
    const s = sectionsOf(b);
    return b.mirrored ? [...s.feeders, ...s.sources, ...s.ties] : [...s.sources, ...s.feeders, ...s.ties];
  });
}

export interface FinishOptions {
  height: number;
  depth: number;
  base: number;
  topBand: number;
  trim: number;
  faces: Record<string, Face>;
  /** distance of the load and line landings from the rear face */
  landing?: { load: number; line: number; bus: number };
  /** plate and handle of a device in its cell, for the click and the tag of the room; `at` is the section from edge to edge */
  spots?: (c: Cell, at: readonly [number, number], face: Face, section: PlannedSection) => Spots | null;
  /** more plain data for the unit's own model */
  extra?: Record<string, unknown>;
}

/** To 0.1 mm. Adding 0 turns a negative zero into a plain one, so that the props survive JSON. */
export const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const FACE_T = 0.04;

/** Sections to a unit: positions, boxes and ports. Every id in `ctx.ids` gets a box, a line port and a load port. */
export function finishLineup(ctx: UnitContext, planned: readonly PlannedSection[], o: FinishOptions): ResolvedUnit {
  const inner = planned.reduce((s, p) => s + p.width, 0);
  const w = inner + 2 * o.trim;
  const { height: h, depth: d } = o;
  const zf = d / 2 - FACE_T / 2;
  const body = ctx.assembly?.id ?? ctx.ids[0]!;
  const parts: PartBox[] = [{ id: body, part: 'body', center: [0, h / 2, 0], size: [r4(w), h, d] }];
  const ports: UnitPort[] = [];
  const at = o.landing ?? { load: 0.2, line: 0.42, bus: 0.64 };
  const xs: number[] = [];
  let x = -inner / 2;
  const pull = new Map<string, number>();
  for (const p of planned) {
    if (p.lineOf) pull.set(p.lineOf, x + p.width / 2);
    x += p.width;
  }
  /** the rear of a section that is less deep stands forward of the rear of the lineup */
  const rearOf = (p: PlannedSection | undefined) => d / 2 - (p?.depth ?? d);
  const land = (id: string, x: number, rear: number) => {
    const line = pull.get(id) ?? x;
    ports.push({ id, end: 'line', at: [r4(line), h, r4(rear + at.line)], entry: 'top' }, { id, end: 'load', at: [r4(x), h, r4(rear + at.load)], entry: 'top' });
  };
  x = -inner / 2;
  const sections: Section[] = planned.map((p, i) => {
    xs.push(r4(x));
    const devices = p.cells.filter((c) => c.id);
    devices.forEach((c, k) => {
      parts.push({ id: c.id!, part: 'cell', center: [r4(x + p.width / 2), r4((c.y0 + c.y1) / 2), r4(zf)], size: [r4(p.width), r4(c.y1 - c.y0), FACE_T] });
      const spots = o.spots?.(c, [x, x + p.width], o.faces[c.id!] ?? 'other', p);
      if (spots)
        for (const [part, s] of [
          ['nameplate', spots.plate],
          ['handle', spots.handle],
        ] as const)
          parts.push({ id: c.id!, part, center: [r4(s.x), r4(s.y), r4(zf)], size: [r4(s.w), r4(s.h), FACE_T] });
      const pitch = Math.min(0.16, (p.width * 0.84) / devices.length);
      land(c.id!, x + p.width / 2 + (k - (devices.length - 1) / 2) * pitch, rearOf(p));
    });
    x += p.width;
    return { n: i + 1, use: p.use, width: r4(p.width), cells: p.cells.map((c) => ({ ...c, y0: r4(c.y0), y1: r4(c.y1) })) };
  });
  const buses: LineupProps['buses'] = [];
  const busIds = ctx.ids.filter((id) => ctx.model.nodes.get(id)!.node.type === 'bus');
  busIds.forEach((id) => {
    const own = planned.map((p, i) => (p.bus === id ? i : -1)).filter((i) => i >= 0);
    // a bus with no device of its own still needs a place: share the band evenly
    const k = busIds.indexOf(id);
    let x0 = own.length ? xs[own[0]!]! : -inner / 2 + (inner * k) / busIds.length;
    let x1 = own.length ? xs[own[own.length - 1]!]! + planned[own[own.length - 1]!]!.width : x0 + inner / busIds.length;
    // the tie section holds the end of both buses
    const last = own.length ? planned[own[own.length - 1]!]! : null;
    const first = own.length ? planned[own[0]! - 1] : undefined;
    if (last?.use === 'tie' && busIds.length > 1) x1 -= last.width / 2;
    if (first?.use === 'tie') x0 -= first.width / 2;
    buses.push({ id, x0: r4(x0), x1: r4(x1) });
    parts.push({ id, part: 'bus', center: [r4((x0 + x1) / 2), r4(h - o.topBand / 2), r4(zf)], size: [r4(x1 - x0), r4(o.topBand), FACE_T] });
    const cx = (x0 + x1) / 2;
    const z = r4(rearOf(planned.find((p, i) => cx < xs[i]! + p.width)) + at.bus);
    ports.push({ id, end: 'line', at: [r4(cx - 0.06), h, z], entry: 'top' }, { id, end: 'load', at: [r4(cx + 0.06), h, z], entry: 'top' });
  });
  const depths = planned.some((p) => p.depth !== undefined && p.depth < d) ? { depths: planned.map((p) => r4(p.depth ?? d)) } : {};
  const props: LineupProps = { faces: o.faces, xs, base: o.base, topBand: o.topBand, trim: o.trim, buses, ...depths, ...o.extra };
  return { size: [r4(w), h, d], sections, parts, ports, props };
}

export const blankCell = (y0: number, y1: number, use: Cell['use'] = 'blank'): Cell => ({ id: null, use, y0, y1 });
export const deviceCell = (d: Device, y0: number, y1: number): Cell => ({ id: d.id, use: 'device', y0, y1, role: d.role, ...(d.switching ? { frameA: d.frame } : {}) });

// ------------------------------------------------------------------ text on the labels

/** Tag of what feeds `id`, or null when the document does not say. */
export function fedFrom(model: Model, id: string): string | null {
  const e = model.incoming.get(id);
  return e?.length ? e.map((x) => model.nodes.get(x.from)!.tag).join(', ') : null;
}
/** Tags of what the lineup is fed from: the supply side of its mains, or of its bus when it has no main. */
export function lineupSources(model: Model, ids: readonly string[]): string[] {
  const inHere = new Set(ids);
  const out: string[] = [];
  for (const id of ids)
    for (const e of model.incoming.get(id)!)
      if (!inHere.has(e.from)) {
        const tag = model.nodes.get(e.from)!.tag;
        if (!out.includes(tag)) out.push(tag);
      }
  return out;
}
/** Rating line of a lineup: only what the document gives. */
export function lineupRating(model: Model, assembly: string | undefined, id: string): string {
  const a = assembly ? model.assemblies.get(assembly) : undefined;
  const n = model.nodes.get(id)!;
  const r = a?.rating ?? n.node.rating;
  const v = a?.volts || n.vLine;
  return [v ? volts(v) : '', r?.phases ? `${r.phases} PH` : '', r?.wires ? `${r.wires} W` : '', r?.a ? amps(r.a) : '', r?.ka ? `${r.ka} kA` : ''].filter(Boolean).join('  ');
}
/** Rating line of a device: trip and frame when they differ. */
export function deviceRating(n: OneLineNode): string {
  const r = n.rating;
  if (!r?.a) return '';
  return r.frameA && r.frameA !== r.a ? `${r.frameA} AF  ${r.a} AT` : `${r.a} A`;
}
export const isMv = (v: number) => v > MV_LIMIT;
export { inch };
export type { V3 };
