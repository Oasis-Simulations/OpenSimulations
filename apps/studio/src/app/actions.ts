/** What the menus, shortcuts and drops do. Each action takes the studio and nothing from React. */
import { parseOneLine, uncheckedOf, type OneLine, type Procedure } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { blankDocument } from '../doc/blank';
import { backTo, labelOf } from '../doc/labels';
import { fileBase, download, PICTURE_TYPES, sortFile } from '../doc/files';
import { sampleLike } from '../doc/samples';
import { markOpen, ownList, readOwn, removeOwn, ROOM, save, sizeText } from '../doc/storage';
import { strays } from '../procedure/start';
import { equipmentChoices, OPEN_UNITS, type ImportJob, type Opened, type Tab, type UiState } from './ui';
import type { Studio } from './studio';

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function notice(s: Studio, text: string, action?: { text: string; run(): void }): void {
  s.ui.setState({ notice: { text, action } });
}
export const showTab = (s: Studio, tab: Tab) => s.ui.setState({ tab, dock: true });

/** Select an item and, on a narrow screen, keep the pane the person is in. */
export function select(s: Studio, id: string | null): void {
  s.session.getState().select(id);
}

/** The choice on the other side of the open units. With several packs: the one that was shown last. */
export const otherEquipment = ({ packs, equipment, lastPack }: Pick<UiState, 'packs' | 'equipment' | 'lastPack'>): string =>
  equipment === OPEN_UNITS ? (lastPack ?? equipmentChoices(packs).at(-1)?.value ?? OPEN_UNITS) : OPEN_UNITS;
/** Between the open units and the pack, and back. */
export function toggleEquipment(s: Studio): void {
  const ui = s.ui.getState();
  if (ui.packs.length) setEquipment(s, otherEquipment(ui));
}
export function setEquipment(s: Studio, equipment: string): void {
  s.ui.setState({ equipment, show: 'built', ...(equipment === OPEN_UNITS ? {} : { lastPack: equipment }) });
}

// ---------------------------------------------------------------- documents

const opened = (s: Studio): Opened => ({ doc: s.session.getState().doc, key: s.ui.getState().key, saved: s.ui.getState().saved });

/** Keep the document in this browser, in the place of `key` or as a new entry. */
export function keep(s: Studio, doc: OneLine, key: string | null): void {
  if (s.embed) return;
  const r = save(doc, key);
  s.ui.setState({ saved: r.state, key: r.state === 'saved' ? r.key : r.state === 'skipped' ? null : key, own: ownList() });
  const show = { text: 'What this browser keeps', run: () => s.ui.setState({ dialog: 'storage' }) };
  if (r.state === 'full')
    notice(
      s,
      `${doc.name} is open, but it is not kept: it needs ${sizeText(r.size)}, and ${sizeText(r.used)} of the ${sizeText(ROOM)} for this page are in use. Remove a one-line, or download this one.`,
      show,
    );
  else if (r.state === 'failed')
    notice(s, `${doc.name} is open, but this browser did not let the page store it. Download it to keep it.`, { text: 'Download', run: () => downloadJson(s) });
}

/** Why a document that parses still cannot run, or null. Asked before the open one is let go. */
function whyNot(doc: OneLine): string | null {
  try {
    createSession(doc).getState().advance(0.2);
    return null;
  } catch (e) {
    return message(e, 'the page met an error in it');
  }
}

/** Put a document in place of the present one. False when it cannot run: the present one stays, and the reason is shown. */
function put(s: Studio, { doc, key }: Opened): boolean {
  const why = whyNot(doc);
  if (why) {
    s.ui.setState({ dialog: null });
    notice(s, `${doc.name} cannot be opened. The reason: ${why.replace(/[.\s]+$/, '')}.`);
    return false;
  }
  const { building } = s.ui.getState();
  s.ui.setState({ building: null, show: 'built' });
  s.session.getState().load(doc);
  // a plant that starts at 20 times the speed, because the one before did, looks broken
  s.session.getState().setSpeed(1);
  building?.building?.dispose();
  s.ui.setState({ importing: null, tab: 'item', scenario: null, asked: null, dialog: null, notice: null, key });
  return true;
}

/** The sample that a document is. Asking must never be what stops a document from opening. */
function twinOf(doc: OneLine): OneLine | undefined {
  try {
    return sampleLike(doc);
  } catch {
    return undefined;
  }
}

/** Open a document in place of the present one, which stays one step back. `key`: it is an own one-line that is kept already. */
export function openDocument(s: Studio, given: OneLine, { how, from, key = null }: { how?: string; from?: string; key?: string | null } = {}): boolean {
  const doc = (key === null && twinOf(given)) || given;
  const before = opened(s);
  if (!put(s, { doc, key })) return false;
  // another plant: look at all of it, and not at the place where an item of the last one stood
  if (key === null) s.ui.getState().room?.overview();
  s.ui.setState((x) => ({ previous: [...x.previous.filter((d) => d.doc !== doc), before].slice(-8) }));
  keep(s, doc, key);
  // storage has the first word: a document that could not be kept is worth more than the way back
  if (!s.ui.getState().notice) sayOpen(s, before, how, from);
  return true;
}

/** The name of the open document as the menu lists it, and the way back to the one before. */
function sayOpen(s: Studio, before: Opened, how?: string, from?: string): void {
  const { key, own } = s.ui.getState();
  const { doc } = s.session.getState();
  const now = labelOf(doc, key, own);
  notice(
    s,
    how ?? `${now} is open${from ? `, from ${from}` : ''}.`,
    before.doc === doc ? undefined : { text: backTo(labelOf(before.doc, before.key, own), now), run: () => goBack(s) },
  );
}

export function goBack(s: Studio): void {
  const { previous, key } = s.ui.getState();
  const to = previous[previous.length - 1];
  if (!to) return;
  const kept = to.key ? readOwn(to.key) : null;
  // a step back in one document undoes a change. From another document, the storage may have a newer one than was open then
  const doc = kept && to.key !== key && to.saved === 'saved' ? kept : to.doc;
  if (!put(s, { doc, key: to.key })) return;
  s.ui.setState({ previous: previous.slice(0, -1) });
  notice(s, `${labelOf(doc, to.key, s.ui.getState().own)} is open again.`);
  // removed from the storage, before or after another one was opened: then it is only open
  const removed = to.key ? !kept : to.saved === 'skipped' && !twinOf(doc);
  if (removed) s.ui.setState({ key: null, saved: 'skipped' });
  else if (doc === kept && !s.embed) {
    markOpen(to.key!);
    s.ui.setState({ saved: 'saved' });
  } else keep(s, doc, to.key);
}

/** Open one of the own one-lines of this browser. */
export function openOwn(s: Studio, key: string): void {
  const doc = readOwn(key);
  if (!doc) return notice(s, 'This one-line is not in the storage of this browser any more, or it cannot be read.');
  const { key: now } = s.ui.getState();
  if (now === key) return s.ui.setState({ dialog: null });
  const before = opened(s);
  if (!put(s, { doc, key })) return;
  markOpen(key);
  s.ui.setState((x) => ({ previous: [...x.previous, before].slice(-8), saved: 'saved' }));
  sayOpen(s, before);
}

/** What the drawing and the exports show of a document beside its items. */
const labels = (d: OneLine) => JSON.stringify([d.name, uncheckedOf(d)]);

/** Change the open document without touching the running plant: for parts that the plant does not read. */
export function patchDocument(s: Studio, patch: Partial<OneLine> | ((d: OneLine) => OneLine)): void {
  const old = s.session.getState().doc;
  const doc = typeof patch === 'function' ? patch(old) : { ...old, ...patch };
  const { model } = s.session.getState();
  s.session.setState({ doc, ...(labels(doc) === labels(old) ? {} : { model: { ...model, doc, unchecked: uncheckedOf(doc) } }) });
  keep(s, doc, s.ui.getState().key);
}
/** False, with the reason in a message, when the document could not be opened again with these procedures. */
export function setProcedures(s: Studio, procedures: Procedure[]): boolean {
  const r = parseOneLine({ ...s.session.getState().doc, procedures });
  if (r.ok) patchDocument(s, { procedures });
  else notice(s, `The steps were not changed. ${r.issues.find((i) => i.severity === 'error')!.text}`);
  return r.ok;
}

export function renameOwn(s: Studio, key: string, name: string): void {
  const clean = name.trim().slice(0, 160);
  if (!clean) return;
  if (key === s.ui.getState().key) return patchDocument(s, { name: clean });
  const doc = readOwn(key);
  if (!doc || doc.name === clean) return;
  save({ ...doc, name: clean }, key, false);
  s.ui.setState({ own: ownList() });
}

export function forgetDocument(s: Studio, key: string): void {
  removeOwn(key);
  const open = s.ui.getState().key === key;
  s.ui.setState({ own: ownList(), ...(open ? { key: null, saved: 'skipped' as const } : {}) });
  if (open) notice(s, 'The one-line is removed from this browser. It stays open until you open another one or close the page.');
}

export function downloadJson(s: Studio): void {
  const { doc } = s.session.getState();
  download(`${fileBase(doc.name)}.json`, JSON.stringify(doc, null, 2), 'application/json');
}

// ---------------------------------------------------------------- files

/** the file that was given last: an older one that is slow to read must not take its place */
let latest: File | null = null;

/** Whatever goes wrong with a file, the person hears it. */
export async function takeFiles(s: Studio, files: readonly File[]): Promise<void> {
  const file = files[0];
  if (!file) return;
  try {
    await takeFile(s, file, files.length);
  } catch (e) {
    s.ui.setState({ importing: null });
    notice(s, `${file.name} could not be opened. ${message(e, 'The page met an error that it does not know.')}`);
  }
}

async function takeFile(s: Studio, file: File, count: number): Promise<void> {
  s.ui.setState({ dialog: null });
  const sorted = sortFile(file);
  if (!sorted.ok) return notice(s, sorted.error);
  const alone = count === 1;
  if (!alone) notice(s, `Only ${file.name} is opened. Open one file at a time.`);
  if (sorted.kind === 'building') {
    const { loadModel } = await import('../building/flow');
    return loadModel(s, file);
  }
  if (alone) s.ui.setState({ notice: null });
  latest = file;
  let data: ArrayBuffer;
  try {
    data = await file.arrayBuffer();
    if (latest !== file) return;
  } catch {
    return notice(s, `${file.name} could not be read from the disk.`);
  }
  if (sorted.ext === '.json') return takeJson(s, file.name, new TextDecoder().decode(data));
  const job: ImportJob = {
    file: { name: file.name, data },
    phase: 'reading',
    progress: 0,
    text: 'Reading the file',
    pages: null,
    page: 1,
    result: null,
    draft: null,
    purpose: 'import',
  };
  if (PICTURE_TYPES.includes(sorted.ext)) s.ui.setState({ importing: { ...job, phase: 'key', text: '' } });
  else {
    s.ui.setState({ importing: job });
    const { startImport } = await import('../importer/flow');
    if (s.ui.getState().importing === job) await startImport(s);
  }
}

/** Read one of our own drawings the way a visitor's file is read. */
export async function takeSampleFile(s: Studio, name: string): Promise<void> {
  let file: File;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}samples/files/${name}`);
    if (!res.ok) throw new Error(String(res.status));
    file = new File([await res.arrayBuffer()], name);
  } catch {
    return notice(s, 'The sample file could not be loaded. Check the network connection.');
  }
  await takeFiles(s, [file]);
}

/** Say everything that is wrong with a file at once, so that a person repairs it in one go. */
function refuseFile(s: Studio, name: string, issues: string[]): void {
  s.ui.setState({ refusedFile: { name, issues: [...new Set(issues)] }, dialog: 'issues', notice: null });
}

/** A JSON file is a one-line or a procedure. */
export function takeJson(s: Studio, name: string, text: string): void {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return notice(s, `${name} is not valid JSON, so it cannot be read.`);
  }
  if (typeof value === 'object' && value !== null && 'steps' in value) {
    const wrong = takeProcedure(s, value);
    return wrong.length ? refuseFile(s, name, wrong) : undefined;
  }
  const r = parseOneLine(value);
  if (!r.ok) {
    const ours = typeof value === 'object' && value !== null && 'schema' in value;
    if (!ours)
      return notice(s, `${name} is not a one-line this page can open. It has no "schema" field that says so.`, {
        text: 'See the format',
        run: () => s.ui.setState({ dialog: 'format' }),
      });
    return refuseFile(
      s,
      name,
      r.issues.filter((i) => i.severity === 'error').map((i) => i.text),
    );
  }
  openDocument(s, r.doc, { from: name });
}

/** Add a procedure to the open document and start it. Returns everything that is wrong with it, and then nothing was changed. */
export function takeProcedure(s: Studio, value: unknown): string[] {
  const { model, doc } = s.session.getState();
  const id = typeof value === 'object' && value !== null && 'id' in value ? value.id : undefined;
  // read as a part of the document, so that its ids are looked up as well
  const r = parseOneLine({ ...doc, procedures: [...doc.procedures.filter((p) => p.id !== id), value] });
  if (!r.ok)
    return r.issues
      .filter((i) => i.severity === 'error')
      .map((i) =>
        i.code === 'missing-node' && model.assemblies.has(i.ids[0]!)
          ? `${i.text.split(' names ')[0]!} expects a state of the lineup ${i.ids[0]!}. Name one of its buses or devices.`
          : i.text,
      );
  const taken = r.doc.procedures[r.doc.procedures.length - 1]!;
  setProcedures(s, r.doc.procedures);
  startProcedure(s, taken.id);
  return [];
}

/** Start it at once when the plant is as drawn. Otherwise the panel asks where to start from: the steps may not fit a plant that somebody has switched. */
export function startProcedure(s: Studio, id: string): void {
  if (strays(s.session.getState()).length) s.ui.setState({ asked: id });
  else playProcedure(s, id);
  showTab(s, 'procedure');
}
export function playProcedure(s: Studio, id: string): void {
  s.ui.setState({ asked: null });
  s.session.getState().startProcedure(id);
}

/** A click on the handle of a device in the room. The plant's refusal is in `session.refused`, and the panel shows it. */
export function operate(s: Studio, id: string): void {
  const { views, apply } = s.session.getState();
  const v = views[id];
  if (!v) return;
  // the room offers this for a device that is known to be open or closed, and that no feed moves
  if (v.operate === 'here' && v.positionKnown && (v.position === 'open' || v.position === 'closed'))
    apply({ cmd: 'switch.set', id, to: v.position === 'closed' ? 'open' : 'closed' });
  showTab(s, 'item');
}

/** Open the drawing editor on the present document, or on a new one. */
export function editDocument(s: Studio, fresh: boolean): void {
  // a frame has no editor, and no way out of one
  if (s.embed) return;
  const doc = fresh ? blankDocument() : s.session.getState().doc;
  s.ui.setState({
    dialog: null,
    importing: {
      file: null,
      phase: 'review',
      progress: 1,
      text: '',
      pages: null,
      page: 1,
      result: { doc, issues: [], notes: [] },
      draft: doc,
      purpose: fresh ? 'new' : 'edit',
    },
  });
}

// ---------------------------------------------------------------- exports

export type ExportKind = 'pdf' | 'dxf' | 'ifc' | 'glb' | 'png';

export async function exportAs(s: Studio, kind: ExportKind): Promise<void> {
  const { doc, model } = s.session.getState();
  const base = fileBase(doc.name);
  const room = s.ui.getState().room;
  if ((kind === 'glb' || kind === 'png') && !room) return notice(s, 'The 3D room is not running, so there is nothing to write yet.');
  s.ui.setState({ busy: `Writing the ${kind.toUpperCase()} file` });
  try {
    if (kind === 'png') download(`${base}-room.png`, await room!.screenshot(), 'image/png');
    else if (kind === 'glb') download(`${base}-room.glb`, await room!.exportGlb(), 'model/gltf-binary');
    else {
      const { writeFile } = await import('../exports/write');
      const out = await writeFile(kind, doc, model, s.ui.getState().equipment);
      download(`${base}.${kind}`, out.data, out.type);
    }
  } catch (e) {
    notice(s, `The ${kind.toUpperCase()} file could not be written. ${message(e, '')}`.trim());
  } finally {
    s.ui.setState({ busy: null });
  }
}
