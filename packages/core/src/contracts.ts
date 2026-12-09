import type { AssemblyKind } from './schema';

export type V2 = [number, number];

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
