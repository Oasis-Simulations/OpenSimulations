/**
 * Names for a person who has to find an item. Drawings give one tag to several items, and four lines
 * that all say "No power is given for P-1" lead nowhere. There the name says where the item is as well.
 */
import type { Issue, OneLine, OneLineNode } from './schema';

const tagOf = (n: OneLineNode) => n.tag ?? n.id;
const list = (l: readonly string[]) => (l.length > 2 ? `${l[0]} and ${l.length - 1} more` : l.join(' and '));

/** Where each item is that shares its tag with another: what feeds it, what it feeds, its lineup, or its place in the row. */
export function placesOf(doc: OneLine): Map<string, string> {
  const same = new Map<string, OneLineNode[]>();
  for (const n of doc.nodes) same.set(tagOf(n), [...(same.get(tagOf(n)) ?? []), n]);
  const out = new Map<string, string>();
  if (same.size === doc.nodes.length) return out;
  const tags = new Map(doc.nodes.map((n) => [n.id, tagOf(n)]));
  const lineups = new Map(doc.assemblies.map((a) => [a.id, a.tag ?? a.id]));
  const near = new Map<string, { from: string[]; to: string[] }>(doc.nodes.map((n) => [n.id, { from: [], to: [] }]));
  for (const e of doc.edges) {
    near.get(e.from)?.to.push(tags.get(e.to) ?? e.to);
    near.get(e.to)?.from.push(tags.get(e.from) ?? e.from);
  }
  for (const [tag, group] of same) {
    if (group.length < 2) continue;
    const say = (what: string, l: readonly string[]) => (l.length && !l.includes(tag) ? `${what} ${list(l)}` : '');
    const ways: ((n: OneLineNode) => string)[] = [
      (n) => say('fed from', near.get(n.id)!.from),
      (n) => say('feeds', near.get(n.id)!.to),
      (n) => (n.in ? `in ${lineups.get(n.in) ?? n.in}` : ''),
      rowOf(group),
    ];
    // one way for the whole group, because "fed from A" beside "in B" does not tell them apart
    for (const way of ways) {
      const words = group.map(way);
      if (words.some((w) => !w) || new Set(words).size < group.length) continue;
      group.forEach((n, i) => out.set(n.id, words[i]!));
      break;
    }
  }
  return out;
}

/** `2 of 4 from the left`: true for any group, and a person can count it on the page. */
function rowOf(group: readonly OneLineNode[]): (n: OneLineNode) => string {
  const at = (k: 'x' | 'y') => group.map((n) => n.pos?.[k] ?? 0);
  const span = (l: number[]) => Math.max(...l) - Math.min(...l);
  const k = span(at('x')) >= span(at('y')) ? 'x' : 'y';
  const drawn = group.every((n) => n.pos);
  const row = drawn ? [...group].sort((a, b) => a.pos![k] - b.pos![k]) : [...group];
  return (n) => `${row.indexOf(n) + 1} of ${group.length}${drawn ? ` from the ${k === 'x' ? 'left' : 'top'}` : ' in the list'}`;
}

/** The remarks, where those that read the same say which item they are about. */
export function toldApart(doc: OneLine, issues: readonly Issue[]): Issue[] {
  const count = new Map<string, number>();
  for (const i of issues) count.set(i.text, (count.get(i.text) ?? 0) + 1);
  if (![...count.values()].some((n) => n > 1)) return [...issues];
  const places = placesOf(doc);
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  return issues.map((i) => {
    const n = count.get(i.text)! > 1 ? i.ids.map((id) => nodes.get(id)).find((x) => x && places.has(x.id)) : undefined;
    if (!n) return i;
    const tag = tagOf(n);
    const at = i.text.indexOf(tag);
    const place = places.get(n.id)!;
    return { ...i, text: at < 0 ? `${tag}, ${place}: ${i.text}` : `${i.text.slice(0, at + tag.length)} (${place})${i.text.slice(at + tag.length)}` };
  });
}
