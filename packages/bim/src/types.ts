import type { Object3D } from 'three';
import type { V3 } from '@openline3d/core';

export interface BuildingElement {
  /** IFC GlobalId, or the node name in a GLB */
  id: string;
  name: string;
  /** IFC class, for example IfcElectricDistributionBoard */
  type: string;
  /** every text on the element that may hold an equipment tag */
  texts: string[];
  center: V3;
  size: V3;
  level?: string;
  /** where each of `texts` was found: `Name`, `Tag`, `Mark`, `Panel Name` ... */
  sources?: string[];
  /** the element this one is a part of */
  parent?: string;
  /** set when the element does not run along the building's axes: its own box, turned by `rotY` about +y */
  turned?: { center: V3; size: V3; rotY: number };
  /** the way the element's own frame faces. A hint only, unless `frontKnown`: modellers do not always follow the convention. */
  front?: V3;
  /** the file says in a property that `front` is the front. Files written by this package do. */
  frontKnown?: boolean;
}

export interface Building {
  name: string;
  format: 'ifc' | 'glb';
  /** metres, +y up, moved so the model sits around the origin */
  object: Object3D;
  elements: BuildingElement[];
  bounds: { min: V3; max: V3 };
  /** what the loader had to leave out or guess */
  notes: string[];
  dispose(): void;
  /** storeys, lowest first, in the same frame as `object` */
  levels: { name: string; y: number }[];
  /** what was taken off the file's own coordinates, in metres, +y up. Add it to get back to them. */
  offset: V3;
  /** the element behind a raycast hit on `object` */
  elementAt(hit: { object: Object3D; faceIndex?: number | null }): BuildingElement | null;
  /** hide or show elements, for example to draw a detailed unit in the place of a plain box */
  setVisible(ids: Iterable<string>, visible: boolean): void;
  /**
   * Name the elements that a section must never cut, instead of the ones named before. Their vertices
   * carry `aWhole` = 1; the shader that cuts reads it. A building of your own may leave this out: the
   * section then cuts what reaches above it.
   */
  keepWhole?(ids: Iterable<string>): void;
  stats: { drawCalls: number; triangles: number; ms: number };
}

export interface LoadOptions {
  /** folder that serves web-ifc.wasm. Leave it out under Vite: the file is then an asset of the app. */
  wasmPath?: string;
  onProgress?(done: number, text: string): void;
  signal?: AbortSignal;
  /** refuse larger files. 512 MB when omitted. */
  maxBytes?: number;
  /** draw elements after this many triangles as plain boxes. 8 million when omitted. */
  maxTriangles?: number;
  /** give up when an IFC file makes no progress for this long. 90 seconds when omitted. */
  stallMs?: number;
  /** GLB only: the axis that is up in the file, when an exporter did not follow the glTF rule (+y) */
  up?: 'y' | 'z';
  /** GLB only: metres per unit in the file. Worked out from the size of the model when omitted. */
  scale?: number;
}

export interface TagMatch {
  /** node or assembly in the one-line */
  id: string;
  element: string;
  /** 0..1 */
  score: number;
  why: string;
  confirmed?: boolean;
  /** the lineup or machine this device is built into, when the match is that unit's element */
  via?: string;
}
export interface MatchResult {
  matches: TagMatch[];
  /** other likely elements for an id, best first */
  candidates: Record<string, TagMatch[]>;
  /** units of the one-line with no element */
  missing: string[];
}
