/** What a person should know about the document itself: readings that nobody checked, and tags that name several items. */
import { uncheckedOf, type Model, type OneLine } from '@openline3d/core';
import { list, tagOf } from '../plant/words';

// the core decides what counts, so that the drawing, the editor and this page ask about the same items
export { uncheckedOf };

/** What the document was read from. A list was never drawn, so nobody can compare it with a drawing. */
export const originalOf = (doc: Pick<OneLine, 'origin'>): 'schedule' | 'drawing' => (/\.csv$/i.test(doc.origin?.file ?? '') ? 'schedule' : 'drawing');

export const uncheckedText = (n: number, original: string) => `${n} ${n === 1 ? `reading of the ${original} is` : `readings of the ${original} are`} not checked`;

/** Mark readings as confirmed by a person. */
export function confirmReadings(doc: OneLine, ids: ReadonlySet<string>): OneLine {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => (ids.has(n.id) && n.source ? { ...n, source: { ...n.source, confidence: 1 } } : n)),
    edges: doc.edges.map((e) => (ids.has(e.id) && e.confidence !== undefined ? { ...e, confidence: 1 } : e)),
  };
}

/** After a confirmation outside the editor: the last answer makes the whole drawing reviewed. */
export function settleReviewed(doc: OneLine): OneLine {
  return doc.origin?.kind === 'import' && uncheckedOf(doc).length === 0 ? { ...doc, origin: { ...doc.origin, reviewed: true } } : doc;
}

/** Everything about an item that a reader can get wrong. Where it stands on the sheet is not part of it. */
const substance = (x: object) => JSON.stringify({ ...x, pos: undefined, bar: undefined, source: undefined, confidence: undefined });
/** What the named connections say now, to know later whether a person changed them after that. */
export const substancesOf = (doc: OneLine, ids: readonly string[]) => new Map(doc.edges.filter((e) => ids.includes(e.id)).map((e) => [e.id, substance(e)]));

/**
 * The document after a check. An uncertain item that the person changed counts as corrected.
 * What only followed from a correction (`followed`, from `substancesOf`) was not looked at, so its question stays open.
 * `reviewed` is true only when the reader asked something and every question has an answer.
 */
export function afterReview(read: OneLine, draft: OneLine, followed: ReadonlyMap<string, string> = new Map()): OneLine {
  const asked = uncheckedOf(read);
  const was = new Map<string, string>([...read.nodes, ...read.edges].map((x) => [x.id, substance(x)]));
  const corrected = new Set<string>();
  for (const x of [...draft.nodes, ...draft.edges]) {
    const now = substance(x);
    if (was.has(x.id) && was.get(x.id) !== now && followed.get(x.id) !== now) corrected.add(x.id);
  }
  const doc = confirmReadings(draft, corrected);
  const settled = uncheckedOf(doc).length === 0 && (asked.length > 0 || draft.origin?.reviewed === true);
  return { ...doc, origin: { kind: 'import', ...draft.origin, reviewed: settled } };
}

/** Where an item stands and what it feeds: the way to tell two items with one tag apart. */
export function wayTo(model: Model, id: string): string {
  const info = model.nodes.get(id);
  if (!info) return '';
  const near = (ids: string[]) =>
    list(
      [...new Set(ids)].map((x) => tagOf(model, x)),
      2,
    );
  const to = near((model.outgoing.get(id) ?? []).map((e) => e.to));
  const from = near((model.incoming.get(id) ?? []).map((e) => e.from));
  return [info.assembly && `in ${tagOf(model, info.assembly)}`, to ? `feeds ${to}` : from && `fed from ${from}`].filter(Boolean).join(', ');
}

/** `wayTo` for several items: with the id where the way alone does not tell them apart. */
export function waysOf(model: Model, ids: readonly string[]): string[] {
  const ways = ids.map((id) => wayTo(model, id));
  return ways.map((w, i) => (w && ways.filter((x) => x === w).length === 1 ? w : [w, `id ${ids[i]}`].filter(Boolean).join(', ')));
}

/** Tags that several items carry, the most frequent first. */
export function doubleTags(model: Model): { tag: string; ids: string[] }[] {
  const by = new Map<string, string[]>();
  for (const { node, tag } of model.nodes.values()) {
    // a bus or a main often has the tag of its lineup, which is not a mistake
    if (node.type === 'bus') continue;
    by.set(tag, [...(by.get(tag) ?? []), node.id]);
  }
  return [...by]
    .filter(([, ids]) => ids.length > 1)
    .map(([tag, ids]) => ({ tag, ids }))
    .sort((a, b) => b.ids.length - a.ids.length || (a.tag < b.tag ? -1 : 1));
}
