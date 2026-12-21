/**
 * Whether a page looks like something other than a one-line. The reader finds something on every
 * page: the doors of a floor plan are arcs, and a table is a set of straight bars. A person who
 * brought the wrong sheet should hear that before a list of 80 things to check, not from it.
 */
import type { NodeType, OneLineNode } from '@openline3d/core';
import { cable, hint, isProse, read } from './grammar';

export type PageKind = 'plan' | 'other-trade' | 'schedule' | 'text' | 'other';

export interface Look {
  kind: PageKind;
  /** what to tell the person, as whole sentences */
  text: string;
}

const NAMED = /\b(ONE|SINGLE|1)[-\s]?LINES?\b|\bSLD\b|\bUNIFILAR\b|\bSCH[EÉ]MA UNIFILAIRE\b|\bEINPOLIG\w*\b/i;
const RISER = /\bRISER\b/i;
/** `SEE ONE-LINE DIAGRAM ON SHEET E-601` stands on every other sheet of a set. */
const POINTS_AWAY = /\b(SEE|REFER|REFERENCE|SHOWN|PER|INDICATED|REQUIRED|ON SHEET|ON THE)\b/i;

const PLAN =
  /\b(FLOOR|SITE|ROOF|GRADING|LANDSCAPE|CEILING|FRAMING|FOUNDATION|DEMOLITION|LIGHTING|POWER|UTILITY|PLUMBING|MECHANICAL|KEY|LEVEL|BASEMENT|ENLARGED|PARTIAL|PARKING|EGRESS|LIFE SAFETY|FURNITURE|EQUIPMENT|PIPING|PAVING|DRAINAGE)\s+(\w+\s+)?PLANS?\b|\bPLAN VIEW\b|\bPLAN\s*[-–]\s*\w+|\b(NORTH|SOUTH|EAST|WEST|FRONT|REAR|SIDE|EXTERIOR|INTERIOR)\s+(\w+\s+)?ELEVATION\b|\b(BUILDING|WALL|CROSS)\s+SECTION\b/i;
const ROOM =
  /^(BED(ROOM)?|BATH(ROOM)?|KITCHEN|LIVING( ROOM)?|DINING( ROOM)?|OFFICE|CORRIDOR|HALL(WAY)?|STAIRS?|LOBBY|TOILET|RESTROOM|STORAGE|CLOSET|CLASSROOM|GARAGE|CONFERENCE( ROOM)?|MEETING( ROOM)?|RECEPTION|BREAK ROOM|LAUNDRY|PORCH|FOYER|PANTRY|MEN|WOMEN|JANITOR|PARKING|((ELECTRICAL|MECHANICAL|SERVER|UTILITY|PUMP|GENERATOR|BATTERY|DATA|SWITCHGEAR|EQUIPMENT|TOILET|STORE|LOAD|ACCESS)\s+(ROOM|YARD|HALL|AREA|CLOSET|ROAD)))\b.{0,8}$/i;
/** 12'-6", 7.33 x 3.15 m, and the scale of a building or of a site */
const DIMENSION =
  /^\d{1,4}\s?['’′]\s?-?\s?\d{0,2}(\s?\d\/\d)?\s?["”″]?$|^\d{1,3}(\s?\d\/\d)?\s?["”″]$|\d\s?["”″]\s?=\s?\d+\s?['’′]|^\d+([.,]\d+)?\s?[x×]\s?\d+([.,]\d+)?\s?m?$|^\d+([.,]\d+)?\s?(m|mm|cm)$/;

const TRADE =
  /\b(PLUMBING|SANITARY|SOIL|WASTE|STORM|VENT|GAS|WATER|SPRINKLER|FIRE\s+(ALARM|PROTECTION|SPRINKLER)|HVAC|MECHANICAL|DUCT|AIR\s?FLOW|TELECOM\w*|TELEPHONE|DATA|NETWORK|FIBER|SECURITY|CCTV|NURSE CALL|AUDIO|PIPING|STEAM|REFRIGERANT|MEDICAL GAS|HYDRONIC|DRAINAGE)\b(\W+\w+){0,3}?\W+(RISERS?|DIAGRAMS?|SCHEMATICS?|ISOMETRICS?|LAYOUT|FLOW)\b/i;
const PIPE =
  /^(\d+(-?\d\/\d)?\s?["”″]?\s?)?(SAN|SS|CW|HW|HWR|HWS|DCW|DHW|VTR|FCO|WCO|WC|LAV|UR|FD|RD|SD|CHWS|CHWR|CWS|CWR|SOV|PRV|RPZ|BFP|TMV|CLEANOUT|FLOOR DRAIN|ROOF DRAIN)$|^\d+(-?\d\/\d)?\s?["”″]\s?(V|VENT|W|WASTE|G|GAS|ST|S)$|^[\d,.]+\s?(CFM|GPM|PSI)$/i;

const TABLE = /\bSCHEDULE\b|\b(BILL OF MATERIALS?|PARTS LIST|MATERIAL LIST|EQUIPMENT LIST|CABLE LIST)\b/i;

const ELECTRICAL: ReadonlySet<NodeType> = new Set<NodeType>([
  'breaker',
  'transformer',
  'generator',
  'utility',
  'ats',
  'sts',
  'ups',
  'pdu',
  'switch',
  'fuse',
  'bus',
  'panel',
  'battery',
]);
const gear = (s: string, type?: NodeType): boolean => {
  const h = hint(s);
  return !!h && h.sure >= 0.7 && ELECTRICAL.has(h.type) && (!type || h.type === type || type === 'panel' || type === 'bus');
};
const rated = (s: string): boolean => {
  if (s.length > 60) return false;
  const r = read(s);
  const { a, v, kva, kw, ka, poles } = r.rating;
  return r.share > 0.5 && !!(a || v || kva || kw || ka || r.hp || r.ct || (poles && r.share > 0.9));
};

export interface Seen {
  lines: readonly { s: string; box: readonly [number, number, number, number]; h: number }[];
  /** straight and curved pieces on the page */
  pieces: number;
  nodes: readonly OneLineNode[];
  edges: readonly { from: string; to: string }[];
}

const SAY: Record<PageKind, string> = {
  plan: 'This page looks like a plan of a building or a site, not like a one-line.',
  'other-trade': 'This page looks like a diagram of another trade, such as pipes, air or alarms, not like an electrical one-line.',
  schedule: 'This page looks like a table or a schedule, not like a one-line.',
  text: 'This page looks like a page of text, not like a one-line.',
  other: 'Hardly anything on this page looks like an electrical symbol, so it may be no one-line.',
};

/** Null for a page that is a one-line, or that may well be one. A wrong word about a good drawing is worse than no word about a wrong one. */
export function notOneLine({ lines, pieces, nodes, edges }: Seen): Look | null {
  if (lines.length < 5) return null;
  let words = 0;
  let prose = 0;
  let letters = 0;
  let inProse = 0;
  const n = { plan: 0, room: 0, trade: 0, pipe: 0, table: 0, riser: 0 };
  for (const { s } of lines) {
    letters += s.length;
    const long = isProse(s);
    if (s.length < 80 && NAMED.test(s) && !POINTS_AWAY.test(s)) return null;
    if (s.length < 90) {
      if (TRADE.test(s)) n.trade++;
      else if (RISER.test(s) && !POINTS_AWAY.test(s)) n.riser++;
      if (PLAN.test(s)) n.plan++;
      if (TABLE.test(s)) n.table++;
    }
    if (long) {
      prose++;
      inProse += s.length;
      continue;
    }
    // the generator of a generator yard is a place
    if (ROOM.test(s) || DIMENSION.test(s)) {
      n.room++;
      continue;
    }
    if (PIPE.test(s)) n.pipe++;
    if (cable(s) || rated(s) || (s.length <= 40 && gear(s))) words++;
  }
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  const wired = nodes.filter((x) => used.has(x.id));
  // an item with a rating, or one whose words say what its shape says
  const real = wired.filter((x) => x.type !== 'load' && (Object.keys(x.rating ?? {}).length > 0 || (x.source?.text ?? '').split(' | ').some((s) => gear(s, x.type)))).length;
  const share = words / Math.max(1, lines.length - prose);
  const kind = kindOf();
  // the name of a power riser, and enough on the page to go with it
  if (n.riser && !n.trade && !n.pipe && words >= 3) return null;
  if (real >= 8 && share >= 0.05) return null;
  const little = words < 3 || (real < 3 && share < 0.035);
  // a plan with its rooms, sizes and title says so itself, also when equipment is named in it
  const sure = kind === 'plan' && n.plan > 0 && n.room >= 4;
  const odd =
    kind === 'schedule' ? real < 4 : kind === 'text' ? real < 3 : kind !== 'other' && (real < 4 || real < 0.12 * wired.length) && (real === 0 || share < (sure ? 0.3 : 0.15));
  return little || odd ? { kind, text: SAY[kind] } : null;

  function kindOf(): PageKind {
    if (n.trade || n.pipe >= 4) return n.plan > n.trade && n.pipe < 4 ? 'plan' : 'other-trade';
    if (n.plan || n.room >= 4) return 'plan';
    if (inProse > 0.55 * letters && prose >= 5) return 'text';
    if (n.table || inTable(lines) > 0.6) return 'schedule';
    return pieces < 0.5 * lines.length && lines.length >= 8 && !wired.length ? 'text' : 'other';
  }
}

/** Share of the texts that stand in a row and in a column with at least three others. */
function inTable(lines: Seen['lines']): number {
  const at = (get: (l: Seen['lines'][number]) => number, step: number) => {
    const m = new Map<number, number>();
    for (const l of lines) {
      const k = Math.round(get(l) / step);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return (l: Seen['lines'][number]) => {
      const k = Math.round(get(l) / step);
      return (m.get(k - 1) ?? 0) + (m.get(k) ?? 0) + (m.get(k + 1) ?? 0);
    };
  };
  const h = [...lines].map((l) => l.h).sort((a, b) => a - b)[Math.floor(lines.length / 2)]! || 1;
  const row = at((l) => l.box[1] + l.box[3], 0.6 * h);
  const left = at((l) => l.box[0], 0.4 * h);
  const middle = at((l) => l.box[0] + l.box[2], 0.8 * h);
  return lines.filter((l) => row(l) >= 4 && (left(l) >= 4 || middle(l) >= 4)).length / lines.length;
}
