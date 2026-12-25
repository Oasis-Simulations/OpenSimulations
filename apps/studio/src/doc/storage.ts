/** The person's own one-lines and the arrangement of the page, in this browser's own storage. Nothing here leaves the computer. */
import { parseOneLine, type OneLine } from '@openline3d/core';
import type { Arrangement } from '../app/ui';
import { sampleLike } from './samples';

const LIST = 'open-line-3d.documents';
const DOC = 'open-line-3d.document.';
/** one document without a list, as earlier versions kept it */
const OLD = 'open-line-3d.document';
const LAYOUT = 'open-line-3d.layout';

/** Browsers stop a page at about 5 million characters. Stopping earlier leaves room for the list and gives a clear answer. */
export const ROOM = 4_500_000;

/** One of the person's own one-lines. The key is its identity: names and ids of documents repeat. */
export interface OwnEntry {
  key: string;
  name: string;
  /** ISO time of the last change */
  savedAt: string;
  items: number;
  /** characters in the storage */
  size: number;
}
interface Shelf {
  /** what was open last: the key of an own document, or `sample:<id>` */
  open: string | null;
  list: OwnEntry[];
}

const isEntry = (x: unknown): x is OwnEntry => {
  const e = x as Partial<OwnEntry> | null;
  return (
    typeof e === 'object' &&
    e !== null &&
    typeof e.key === 'string' &&
    typeof e.name === 'string' &&
    typeof e.savedAt === 'string' &&
    Number.isFinite(e.items) &&
    Number.isFinite(e.size)
  );
};

function readShelf(): Shelf {
  try {
    const x = JSON.parse(localStorage.getItem(LIST) ?? 'null') as { open?: unknown; list?: unknown } | null;
    const list = Array.isArray(x?.list) ? x.list.filter(isEntry) : [];
    const shelf: Shelf = { open: typeof x?.open === 'string' ? x.open : null, list };
    return localStorage.getItem(OLD) === null ? shelf : takeOver(shelf);
  } catch {
    return { open: null, list: [] };
  }
}
const writeShelf = (s: Shelf) => localStorage.setItem(LIST, JSON.stringify(s));

/** A document from before there was a list becomes an entry of it. When that does not fit it stays where it is, for the next time. */
function takeOver(shelf: Shelf): Shelf {
  const raw = localStorage.getItem(OLD)!;
  let x: { doc?: unknown; savedAt?: unknown } | null;
  try {
    x = JSON.parse(raw) as typeof x;
  } catch {
    return shelf;
  }
  const r = parseOneLine(x?.doc);
  if (!r.ok) return shelf;
  const text = JSON.stringify(r.doc);
  const key = newKey();
  const next: Shelf = { open: shelf.open ?? key, list: [...shelf.list, entryOf(key, r.doc, text, typeof x?.savedAt === 'string' ? x.savedAt : new Date().toISOString())] };
  // the old one goes first: two copies of a large document may not fit
  localStorage.removeItem(OLD);
  try {
    localStorage.setItem(DOC + key, text);
    writeShelf(next);
    return next;
  } catch {
    localStorage.removeItem(DOC + key);
    localStorage.setItem(OLD, raw);
    return shelf;
  }
}

const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const entryOf = (key: string, doc: OneLine, text: string, savedAt: string): OwnEntry => ({ key, name: doc.name, savedAt, items: doc.nodes.length, size: text.length });

/** The own one-lines, newest first. */
export function ownList(): OwnEntry[] {
  return readShelf().list.sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

export function readOwn(key: string): OneLine | null {
  try {
    const r = parseOneLine(JSON.parse(localStorage.getItem(DOC + key) ?? 'null'));
    return r.ok ? r.doc : null;
  } catch {
    return null;
  }
}

/** What was open when the page was left: an own document, or the id of a sample. */
export function readOpen(): { key: string; doc: OneLine } | { sample: string } | null {
  const { open } = readShelf();
  if (!open) return null;
  if (open.startsWith('sample:')) return { sample: open.slice(7) };
  const doc = readOwn(open);
  return doc && { key: open, doc };
}

export type Saved = { state: 'saved'; key: string } | { state: 'skipped' } | { state: 'full'; used: number; size: number } | { state: 'failed' };

/**
 * Keep a document. With `key` it takes the place of that one. An unchanged sample is not kept, since
 * every copy of the page has it. The same document opened twice stays one entry. `opens`: it is also
 * the one that comes back after a reload.
 */
export function save(doc: OneLine, key: string | null, opens = true): Saved {
  try {
    const shelf = readShelf();
    const sample = key ? undefined : sampleLike(doc);
    if (sample) {
      writeShelf({ ...shelf, open: `sample:${sample.id}` });
      return { state: 'skipped' };
    }
    const text = JSON.stringify(doc);
    const mine = key ?? shelf.list.find((e) => e.size === text.length && localStorage.getItem(DOC + e.key) === text)?.key ?? newKey();
    const others = shelf.list.filter((e) => e.key !== mine);
    const used = others.reduce((sum, e) => sum + e.size, 0);
    if (used + text.length > ROOM) return { state: 'full', used, size: text.length };
    localStorage.setItem(DOC + mine, text);
    writeShelf({ open: opens ? mine : shelf.open, list: [...others, entryOf(mine, doc, text, new Date().toISOString())] });
    return { state: 'saved', key: mine };
  } catch {
    return { state: 'failed' };
  }
}

/** Only what is open changed: the own document with this key keeps its date. */
export function markOpen(key: string): void {
  try {
    writeShelf({ ...readShelf(), open: key });
  } catch {
    // storage is blocked: the page starts with the sample next time
  }
}

export function removeOwn(key: string): void {
  try {
    const shelf = readShelf();
    localStorage.removeItem(DOC + key);
    writeShelf({ open: shelf.open === key ? null : shelf.open, list: shelf.list.filter((e) => e.key !== key) });
  } catch {
    // storage is blocked, so nothing was kept
  }
}

/** "Dec 24, 2026, 2:30 PM" in the time of this computer. */
export function dateText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'at an unknown time' : d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

/** 1,234,567 characters as "1.2 MB", in the unit people know from files. */
export const sizeText = (chars: number) => (chars < 100_000 ? `${Math.max(1, Math.round(chars / 1000))} KB` : `${(chars / 1_000_000).toFixed(1)} MB`);

const within = (v: unknown, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : null);

export function readArrangement(): Partial<Arrangement> {
  try {
    const x = JSON.parse(localStorage.getItem(LAYOUT) ?? '{}') as Record<string, unknown>;
    return {
      split: within(x.split, 20, 75),
      height: within(x.height, 96, 2000),
      ...(typeof x.dock === 'boolean' ? { dock: x.dock } : {}),
      walked: x.walked === true,
      welcomed: x.welcomed === true,
    };
  } catch {
    return {};
  }
}

export function saveArrangement({ split, height, dock, walked, welcomed }: Arrangement): void {
  try {
    localStorage.setItem(LAYOUT, JSON.stringify({ split, height, dock, walked, welcomed }));
  } catch {
    // storage is blocked: the page starts as new next time
  }
}
