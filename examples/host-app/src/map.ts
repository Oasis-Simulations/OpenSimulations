// The piece to copy: from your drawing to the document that the room reads. The fields of the
// document are in docs/SCHEMA.md.
import { parseOneLine, type ExternalStates, type OneLine, type OneLineInput } from '@openline3d/core';
import type { Drawing, Item, Reading } from './company';

type Node = OneLineInput['nodes'][number];

// One table for each word that differs. TypeScript reports a category that you add later and forget here.
const TYPE: Record<Item['cat'], Node['type']> = { SRC: 'utility', GEN: 'generator', TX: 'transformer', CB: 'breaker', BUS: 'bus', XFER: 'ats', LOAD: 'load' };
const ROLE = { M: 'main', F: 'feeder', G: 'generator' } as const;
const USE = { PUMP: 'pump', RACKS: 'rack-row', COOLING: 'crah' } as const;
const GEAR = { SWGR: 'lv-switchgear', PNL: 'panelboard' } as const;
const INPUT = { NORM: 'normal', EMERG: 'emergency' } as const;
const POSITION = { O: 'open', C: 'closed', T: 'tripped' } as const;

export function toOneLine(d: Drawing): OneLine {
  const result = parseOneLine({
    schema: 'open-line-3d/1',
    id: d.id,
    name: d.site,
    // a cabinet is one thing in the room; its breakers and buses name it with `in`
    assemblies: d.gear.map((g) => ({ id: g.id, tag: g.tagNo, kind: GEAR[g.type], rating: { v: g.volts, a: g.amps } })),
    // keep your own ids: then selection and readings need no table between the two sides
    nodes: d.items.map(toNode),
    // from the supply to the load, also when your drawing stores it the other way round
    edges: d.links.map((l) => ({ id: `${l.from}-${l.to}`, from: l.from, to: l.to, port: l.at && INPUT[l.at] })),
  } satisfies OneLineInput);
  // every issue names the item and what is wrong with it
  if (!result.ok) throw new Error(result.issues.map((i) => i.text).join('\n'));
  return result.doc;
}

/** A field that you do not know stays undefined. The room then says nothing about it, which is better than a guess. */
function toNode(i: Item): Node {
  return {
    id: i.id,
    tag: i.tagNo,
    type: TYPE[i.cat],
    in: i.gear,
    role: i.fn && ROLE[i.fn],
    load: i.use && USE[i.use],
    rating: { v: i.volts, vSecondary: i.voltsOut, a: i.amps, kva: i.kva, kw: i.kw },
  };
}

/** An answer older than this is no longer news. */
const MAX_AGE_MS = 10_000;

/**
 * Positions and lock counts as the room takes them. `seen` is when the control system last answered. The
 * room draws an old position as "last known", and everything that depends on it as unknown.
 */
export function toStates(readings: Record<string, Reading>, seen: number): ExternalStates {
  const common = { at: new Date(seen).toISOString(), stale: Date.now() - seen > MAX_AGE_MS };
  return Object.fromEntries(Object.entries(readings).map(([id, r]) => [id, { ...common, position: r.status && POSITION[r.status], lockCount: r.locks }]));
}
