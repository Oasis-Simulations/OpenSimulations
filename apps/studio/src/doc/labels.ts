/** What to call an open or a kept document, so that two with one name can be told apart. The document itself keeps its name. */
import type { OneLine } from '@openline3d/core';
import { SAMPLES } from './samples';
import type { OwnEntry } from './storage';

/** The key of an entry starts with the time when it was made. */
const madeAt = (key: string) => parseInt(key, 36) || 0;

/** Name of each own one-line, by key: "Plant", "Plant (2)", and "Office building (yours)" for a changed sample. */
export function ownLabels(own: readonly OwnEntry[]): Map<string, string> {
  const used = new Set(SAMPLES.map((d) => d.name));
  const out = new Map<string, string>();
  for (const e of [...own].sort((a, b) => madeAt(a.key) - madeAt(b.key) || (a.key < b.key ? -1 : 1))) {
    const base = SAMPLES.some((d) => d.name === e.name) ? `${e.name} (yours)` : e.name;
    let label = base;
    for (let n = 2; used.has(label); n++) label = `${base} (${n})`;
    used.add(label);
    out.set(e.key, label);
  }
  return out;
}

export function labelOf(doc: OneLine, key: string | null, own: readonly OwnEntry[]): string {
  return (key && ownLabels(own).get(key)) || doc.name;
}

/** The way back to the document before this one. One that is not kept can have the name of the open one. */
export const backTo = (before: string, now: string): string => (before === now ? 'Back to the one before' : `Back to ${before}`);
