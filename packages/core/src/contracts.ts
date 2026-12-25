/**
 * Contracts between packages. Plain data only: no DOM, no three.js.
 *
 * World frame: metres, +y up. A unit's own frame has its origin at floor level in the middle of
 * its footprint, with its front facing +z. `rotY` turns it about +y.
 */
import type { AssemblyKind, OneLineNode } from './schema';
import type { AssemblyInfo, Model } from './model';

export type V3 = [number, number, number];
export type V2 = [number, number];

// ------------------------------------------------------------------ equipment

/** The 3D units of the open catalogue. A pack may add kinds of its own. */
export const EQUIP_KINDS = [
  'utility-service',
  'padmount-transformer',
  'dry-transformer',
  'mv-switchgear',
  'lv-switchgear',
  'switchboard',
  'mcc',
  'panelboard',
  'disconnect',
  'bypass-cabinet',
  'generator',
  'ats',
  'sts',
  'ups',
  'battery-cabinet',
  'pdu',
  'rpp',
  'rack-row',
  'crah',
  'chiller',
  'pump',
  'load-box',
] as const;
export type EquipKind = (typeof EQUIP_KINDS)[number];

/** Where a unit may stand. */
export type Siting = 'outdoor' | 'floor' | 'wall' | 'raised-floor';

export interface Cite {
  /** document, standard or data sheet, with its number and edition */
  doc: string;
  where?: string;
  url?: string;
  /** what the cite supports */
  fact: string;
  /** `verified`: read in the document. `typical`: common practice, no single source. */
  basis: 'verified' | 'typical';
}

/** One device compartment in a lineup section. Heights are from the floor, in metres. */
export interface Cell {
  /** node built into this cell, or null for a blank or instrument compartment */
  id: string | null;
  use: 'device' | 'blank' | 'instrument' | 'metering' | 'cable' | 'bus';
  y0: number;
  y1: number;
  role?: OneLineNode['role'];
  frameA?: number;
}

export interface Section {
  /** 1-based number, printed on the section */
  n: number;
  use: 'main' | 'tie' | 'feeder' | 'generator' | 'metering' | 'transition' | 'blank';
  width: number;
  cells: Cell[];
}

/** A box, in the unit's frame, that stands for one node or one part of it. Used for picking, status and labels. */
export interface PartBox {
  /** node id or assembly id */
  id: string;
  /** what the box is: `body`, `cell`, `controller`, `nameplate`, `handle` ... */
  part: string;
  center: V3;
  size: V3;
  /** outward direction of the face a person reads; +z when omitted */
  normal?: V3;
}

/** Where a conductor enters or leaves a unit, in the unit's frame. */
export interface UnitPort {
  /** node the conductor lands on */
  id: string;
  end: 'line' | 'load';
  at: V3;
  entry: 'top' | 'bottom';
}

/** What a unit is asked to stand for. */
export interface UnitContext {
  model: Model;
  /** node ids this unit stands for; the first is the primary */
  ids: string[];
  assembly?: AssemblyInfo;
}

export interface ResolvedUnit {
  /** width, height, depth */
  size: V3;
  sections?: Section[];
  parts: PartBox[];
  ports: UnitPort[];
  /** when this size stands somewhere else than the spec says, such as a floor-standing load bank */
  siting?: Siting;
  /** when this size needs other free space or rear access than the spec says */
  clearance?: UnitSpec['clearance'];
  rearAccess?: boolean;
  /** unit-specific plain data for the 3D model */
  props?: Record<string, unknown>;
}

/** The pure half of an equipment unit. The 3D half is a React component with the same kind. */
export interface UnitSpec {
  kind: string;
  title: string;
  /** the product that this unit shows, as a person would say it: maker, series, size. Only a unit of a pack has one. */
  product?: string;
  siting: Siting;
  /** minimum free depth in metres, before the voltage rule is applied */
  clearance: { front: number; rear: number; side: number; top: number };
  /** a unit with rear access cannot stand against a wall */
  rearAccess: boolean;
  resolve(ctx: UnitContext): ResolvedUnit;
  sources: Cite[];
  /** a pack unit that stands in for an open one, when `matches` says so */
  replaces?: EquipKind;
  /** usually a test on the node or assembly `model` text */
  matches?(ctx: UnitContext): boolean;
}

export type Catalog = Readonly<Record<string, UnitSpec>>;

// ------------------------------------------------------------------ 3D room plan

export type RoomUse = 'utility-yard' | 'generator-yard' | 'mv-room' | 'electrical-room' | 'ups-room' | 'battery-room' | 'data-hall' | 'mechanical' | 'corridor' | 'general';

export interface Door {
  /** centre on the floor plan */
  at: V2;
  width: number;
  height: number;
  /** wall the door is in: along x or along z */
  along: 'x' | 'z';
  /** room ids on both sides; null is outdoors */
  between: [string | null, string | null];
  exit: boolean;
}

export interface PlanRoom {
  id: string;
  use: RoomUse;
  name: string;
  side?: string;
  /** x0, z0, x1, z1 */
  rect: [number, number, number, number];
  floorY: number;
  /** underside of structure; 0 outdoors */
  ceilingY: number;
  outdoor: boolean;
}

export interface PlacedUnit extends ResolvedUnit {
  key: string;
  kind: string;
  /** node ids this unit stands for; the first is the primary */
  ids: string[];
  assembly?: string;
  tag: string;
  pos: V3;
  rotY: number;
  room: string;
  siting: Siting;
}

/** Working space in front of (or behind) a unit, as marked on the floor. */
export interface ClearZone {
  unit: string;
  face: 'front' | 'rear';
  rect: [number, number, number, number];
  depth: number;
  /** the rule that set the depth */
  rule: string;
}

export interface PlanRoute {
  edge: string;
  kind: 'tray' | 'busway' | 'underground' | 'internal';
  pts: V3[];
}

export interface RoomPlan {
  rooms: PlanRoom[];
  doors: Door[];
  units: PlacedUnit[];
  clear: ClearZone[];
  routes: PlanRoute[];
  /** overhead pathway segments, merged, for ladder tray and hangers */
  trays: { a: V3; b: V3; width: number }[];
  bounds: [number, number, number, number];
  /** where a visitor starts, and what they look at */
  start: { eye: V3; at: V3 };
  notes: { severity: 'info' | 'warning'; text: string; units: string[] }[];
}

/** Where a node or assembly is in the world. Both the built room and a loaded building model give these. */
export interface Anchor {
  id: string;
  center: V3;
  size: V3;
  /** horizontal direction out of the face a person stands in front of */
  normal: V3;
  /** placed unit key, or the id of the building element */
  host: string;
  room?: string;
  /** false when the element was matched by a rule and nobody has confirmed it */
  confirmed?: boolean;
}
export type AnchorMap = Record<string, Anchor>;

// ------------------------------------------------------------------ 2D sheet

export type SheetSymbol =
  | 'utility'
  | 'generator'
  | 'transformer'
  | 'bus'
  | 'breaker'
  | 'drawout-breaker'
  | 'switch'
  | 'fuse'
  | 'ats'
  | 'sts'
  | 'ups'
  | 'battery'
  | 'pdu'
  | 'panel'
  | 'load'
  | 'motor';

export interface SheetNode {
  id: string;
  symbol: SheetSymbol;
  x: number;
  y: number;
  /** direction power flows through the symbol on the sheet */
  dir: 'down' | 'up' | 'left' | 'right';
  /** hit box: x, y, w, h */
  box: [number, number, number, number];
  bar?: { half: number; dir: 'h' | 'v' };
  /** where each connection lands, keyed by edge id */
  taps: Record<string, V2>;
  label: { x: number; y: number; anchor: 'start' | 'middle' | 'end'; lines: string[] };
}

export interface SheetWire {
  edge: string;
  pts: V2[];
}

export interface SheetGroup {
  id: string;
  kind: AssemblyKind;
  tag: string;
  rect: [number, number, number, number];
}

export interface SheetLayout {
  w: number;
  h: number;
  nodes: Record<string, SheetNode>;
  wires: SheetWire[];
  groups: SheetGroup[];
  /** `drawing`: positions from the document. `auto`: computed here. */
  source: 'drawing' | 'auto';
}

// ------------------------------------------------------------------ external state

/**
 * State another system sends in. It overrides what the model computes for the same id, and the
 * viewer always shows that the value came from outside, with its age.
 */
export interface ExternalState {
  state?: 'energized' | 'dead' | 'unknown';
  position?: 'open' | 'closed' | 'tripped' | 'racked-out';
  /** locks or permits the other system reports on this device. Shown, never computed. */
  lockCount?: number;
  /** short text for the tag, 24 characters at most */
  label?: string;
  /** CSS colour for a phase or work-zone view */
  color?: string;
  /** ISO time of the reading */
  at?: string;
  /** set on this side, never by the sender: the reading is too old, so a position in it is the last one known and no more */
  stale?: boolean;
  /** set on this side, never by the sender: when the position and the state were last known to be true. */
  times?: ReadingTimes;
}
/** Milliseconds by the clock of this computer. */
export interface ReadingTimes {
  position?: number;
  state?: number;
  /** A full message brought another value after a silence. Until here the one before it was known to be true. */
  before?: { position?: number; state?: number };
}
export type ExternalStates = Record<string, ExternalState>;
