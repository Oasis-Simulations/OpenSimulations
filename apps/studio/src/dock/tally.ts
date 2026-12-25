/**
 * What is wrong, and what is only worth knowing. One list for the panel, for the count on its tab, for
 * the status bar and for the item, so that no two of them can disagree.
 *
 * - A problem is critical or a warning, wherever it was found: in the plant as it is switched now, in
 *   the drawing, or in the room.
 * - A remark says something about the plant or the drawing that does not ask for an action.
 * - An assumption is what the layout of the room took for granted.
 */
import { useMemo } from 'react';
import type { Finding, Issue, Model, OneLine } from '@openline3d/core';
import { useSession } from '@openline3d/session';
import { useUi } from '../app/studio';
import type { UiState } from '../app/ui';
import { doubleTags, originalOf, uncheckedOf, uncheckedText, waysOf } from '../doc/remarks';

export type Level = Finding['severity'];
export interface Entry {
  key: string;
  level: Level;
  text: string;
  ids: readonly string[];
  /** say where each item is, because they share a tag */
  way?: boolean;
  /** the panel of the item gives this as its reason already */
  said?: boolean;
  /** readings that a person can check in the editor */
  check?: boolean;
}
export interface Tally {
  plant: Entry[];
  drawing: Entry[];
  room: Entry[];
  critical: number;
  warning: number;
  remarks: number;
  /** how many things the layout assumed. They are listed under "How this room was made" */
  assumptions: number;
}

/** Two items with one tag give two lines with the same words. Each of them says which item it is about. */
function tellApart(model: Model, entries: Entry[]): void {
  const by = new Map<string, Entry[]>();
  for (const e of entries) if (e.ids.length === 1) by.set(e.text, [...(by.get(e.text) ?? []), e]);
  for (const same of by.values()) {
    if (same.length < 2) continue;
    const ways = waysOf(
      model,
      same.map((e) => e.ids[0]!),
    );
    same.forEach((e, i) => (e.text = `${e.text} This is the one ${ways[i]!.replace(/^id /, 'with the id ')}.`));
  }
}

export function tally(p: {
  doc: OneLine;
  model: Model;
  findings: readonly Finding[];
  issues: readonly Issue[];
  notes: UiState['roomNotes'];
  faults: UiState['roomFaults'];
}): Tally {
  const plant = p.findings.map((f): Entry => ({ key: `${f.code} ${f.ids.join()}`, level: f.severity, text: f.text, ids: f.ids, said: f.code === 'source-not-drawn' }));
  const drawing: Entry[] = [];
  const open = uncheckedOf(p.doc);
  const original = originalOf(p.doc);
  if (open.length)
    drawing.push({
      key: 'unchecked',
      level: 'warning',
      text: `${uncheckedText(open.length, original)}. The reader was not sure of ${open.length === 1 ? 'it. Compare it' : 'them. Compare each'} with the ${original}.`,
      ids: open.map((x) => x.id),
      check: true,
    });
  else if (p.doc.origin?.kind === 'import' && !p.doc.origin.reviewed)
    drawing.push({
      key: 'read',
      level: 'info',
      text: `Read from ${p.doc.origin.file ?? 'a file'}. The reader marked nothing as uncertain, and nobody has confirmed it. Compare it with the ${original}.`,
      ids: [],
    });
  p.issues.forEach((i, n) => drawing.push({ key: `${i.code} ${n}`, level: i.severity === 'error' ? 'critical' : i.severity, text: i.text, ids: i.ids }));
  tellApart(p.model, plant);
  tellApart(p.model, drawing);
  for (const t of doubleTags(p.model)) drawing.push({ key: `tag ${t.tag}`, level: 'info', text: `${t.ids.length} items share the tag ${t.tag}.`, ids: t.ids, way: true });
  const room = [
    ...p.faults.map((f, n): Entry => ({ key: `fault ${n}`, level: 'warning', text: f.text, ids: f.units })),
    ...p.notes.filter((x) => x.severity === 'warning').map((x, n): Entry => ({ key: `note ${n}`, level: 'warning', text: x.text, ids: x.units })),
  ];
  const all = [...plant, ...drawing, ...room];
  const of = (level: Level) => all.filter((x) => x.level === level).length;
  return { plant, drawing, room, critical: of('critical'), warning: of('warning'), remarks: of('info'), assumptions: p.notes.filter((x) => x.severity === 'info').length };
}

export function useTally(): Tally {
  const findings = useSession((s) => s.solution.findings);
  const issues = useSession((s) => s.issues);
  const doc = useSession((s) => s.doc);
  const model = useSession((s) => s.model);
  const notes = useUi((s) => s.roomNotes);
  const faults = useUi((s) => s.roomFaults);
  return useMemo(() => tally({ doc, model, findings, issues, notes, faults }), [doc, model, findings, issues, notes, faults]);
}

export const remarkText = (n: number) => `${n} ${n === 1 ? 'remark' : 'remarks'}`;
