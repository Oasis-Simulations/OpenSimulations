/** What the page shows, as opposed to what the plant does. One small store. */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { OneLine, RoomPlan } from '@openline3d/core';
import type { Building, MatchResult, TagMatch } from '@openline3d/bim';
import type { ImportResult } from '@openline3d/import';
import type { CameraMode, Quality, RoomViewHandle } from '@openline3d/viewer';
import type { OwnEntry } from '../doc/storage';

export type Pane = 'drawing' | 'room';
export type Tab = 'item' | 'problems' | 'events' | 'procedure' | 'feed' | 'building';
export type DialogName = 'open' | 'building' | 'embed' | 'keys' | 'labels' | 'storage' | 'room-notes' | 'issues' | 'format' | 'about' | 'safety';

/** An open document and its place in this browser's storage. No key: it is a sample, or it is not kept. */
export interface Opened {
  doc: OneLine;
  key: string | null;
  /** whether the storage had it as it is here when another one took its place */
  saved?: UiState['saved'];
}
export type RoomNote = RoomPlan['notes'][number];

/** A unit in the room that shows a product of a pack in place of an open unit. */
export interface PackUnit {
  key: string;
  /** the lineup and every item that this unit stands for */
  ids: string[];
  /** the product as the pack names it */
  product: string;
  /** maker and model as the document gives them; null when it names none and the rating alone decided */
  asked: string | null;
}
export interface Swap {
  /** the choice before */
  from: string;
  /** the choice that is shown now */
  to: string;
  total: number;
  /** keys of the units that look different: ids of lineups and items */
  changed: string[];
}

export interface ImportJob {
  file: { name: string; data: ArrayBuffer } | null;
  phase: 'reading' | 'key' | 'review' | 'error';
  requestedPage?: number;
  /** 0..1 */
  progress: number;
  text: string;
  /** pages in the file, or null when the reader does not say */
  pages: number | null;
  page: number;
  result: ImportResult | null;
  /** the document as corrected so far */
  draft: OneLine | null;
  /** connections that were turned because of a correction, by id: nobody has looked at them yet */
  followed?: ReadonlyMap<string, string>;
  /** `edit` when the open document is being changed, not a new one read */
  purpose: 'import' | 'edit' | 'new';
}

export interface BuildingJob {
  name: string;
  phase: 'loading' | 'ready' | 'error';
  progress: number;
  text: string;
  building: Building | null;
  result: MatchResult | null;
  /** the choices in force: the matcher's, as changed and confirmed by the person */
  matches: TagMatch[];
  /** one-line id that waits for a click on its element in the model */
  picking: string | null;
}

export interface Notice {
  text: string;
  action?: { text: string; run(): void };
}

export interface UiState {
  /** width of the drawing in percent. Null follows the shape of the window. */
  split: number | null;
  /** height of the panels in pixels. Null is as low as the selected item allows. */
  height: number | null;
  full: Pane | null;
  /** the pane in view on a narrow screen */
  narrow: Pane;
  dock: boolean;
  tab: Tab;
  dialog: DialogName | null;
  /** the last file that could not be opened, with every reason */
  refusedFile: { name: string; issues: string[] } | null;
  notice: Notice | null;
  importing: ImportJob | null;
  building: BuildingJob | null;
  show: 'built' | 'building';
  /** optional equipment packs, known once the 3D code is here */
  packs: readonly { id: string; name: string; units: number }[];
  /** which models stand in the room: every pack, the open units, or one pack (`packChoice`) */
  equipment: string;
  /** the choice to go back to from the open units */
  lastPack: string | null;
  /** the units that a pack stands in for now */
  packUnits: readonly PackUnit[];
  /** ids of the items that a pack has a model for, whether it is shown now or not */
  packOffers: readonly string[];
  /** what the last change of equipment did, until somebody closes the message */
  swap: Swap | null;
  mode: CameraMode;
  quality: Quality;
  labels: boolean;
  clearances: boolean;
  room: RoomViewHandle | null;
  roomState: 'loading' | 'ready' | 'no-webgl' | 'failed';
  /** what the layout assumed, and what it could not meet */
  roomNotes: readonly RoomNote[];
  /** parts of the room that could not be drawn as they should, in plain words */
  roomFaults: readonly { text: string; units: string[] }[];
  /** documents that were open before this one, newest last */
  previous: Opened[];
  /** the entry of the open document in the list of own one-lines */
  key: string | null;
  own: readonly OwnEntry[];
  saved: 'saved' | 'skipped' | 'full' | 'failed';
  /** a long job that runs in the background, such as writing pictures */
  busy: string | null;
  /** the scenario that was started last */
  scenario: { title: string; watch: string } | null;
  /** a procedure that waits for an answer: start from the normal state, or from where the plant is */
  asked: string | null;
  /** this browser has walked before, so the hint how to walk is not needed */
  walked: boolean;
  /** this browser has seen what the page is, and closed the line that says it */
  welcomed: boolean;
}
export type Ui = StoreApi<UiState>;

/** The parts of the page that a person arranges, and that wait for them next time. */
export type Arrangement = Pick<UiState, 'split' | 'height' | 'dock' | 'walked' | 'welcomed'>;

export const ALL_PACKS = 'all';
export const OPEN_UNITS = 'open';
/** One pack among several. By its id, because two packs can have one name, and a name can be any word. */
export const packChoice = (pack: { id: string }): string => `pack:${pack.id}`;

/** The choices of equipment, with one line on what each of them is. With one pack, "all packs" and that pack are the same thing. */
export function equipmentChoices(packs: UiState['packs']): { value: string; text: string; note: string }[] {
  if (!packs.length) return [];
  const many = packs.length > 1;
  return [
    { value: OPEN_UNITS, text: 'Open units', note: 'Generic models of this project. No maker, free to share' },
    ...packs.map((p) => ({
      value: many ? packChoice(p) : ALL_PACKS,
      text: p.name,
      note: `${p.units} ${p.units === 1 ? 'product' : 'products'} in this pack, where the rating fits. Open units elsewhere`,
    })),
    ...(many ? [{ value: ALL_PACKS, text: 'All packs', note: 'Every product that fits, from the first pack that has it' }] : []),
  ];
}

export function createUi(patch: Partial<UiState> = {}): Ui {
  return createStore<UiState>()(() => ({
    split: null,
    height: null,
    full: null,
    narrow: 'room',
    dock: true,
    tab: 'item',
    dialog: null,
    refusedFile: null,
    notice: null,
    importing: null,
    building: null,
    show: 'built',
    packs: [],
    equipment: ALL_PACKS,
    lastPack: null,
    packUnits: [],
    packOffers: [],
    swap: null,
    mode: 'orbit',
    quality: 'auto',
    labels: true,
    clearances: false,
    room: null,
    roomState: 'loading',
    roomNotes: [],
    roomFaults: [],
    previous: [],
    key: null,
    own: [],
    saved: 'skipped',
    busy: null,
    scenario: null,
    asked: null,
    welcomed: false,
    walked: false,
    ...patch,
  }));
}
