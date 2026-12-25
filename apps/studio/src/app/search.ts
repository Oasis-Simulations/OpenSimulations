/** What the field "Find a tag" looks through, and the order of what it finds. */
import { ASSEMBLY_NAMES, TYPE_NAMES, type Model } from '@openline3d/core';
import { doubleTags, waysOf } from '../doc/remarks';

export interface Findable {
  id: string;
  tag: string;
  what: string;
}

/** Letters and digits of every script: a tag is found without its dashes and blanks. */
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export function findables(model: Model): Findable[] {
  // equal lines help nobody: say where each one is, and give its id where that is the same too
  const ways = new Map(doubleTags(model).flatMap(({ ids }) => waysOf(model, ids).map((way, i) => [ids[i]!, way] as const)));
  return [
    // a bus often has the tag of its lineup, and the lineup is what people look for
    ...[...model.assemblies.values()].map((a) => ({ id: a.id, tag: a.tag, what: a.name !== a.tag ? a.name : ASSEMBLY_NAMES[a.kind] })),
    ...[...model.nodes.values()].map(({ node, tag }) => ({ id: node.id, tag, what: ways.get(node.id) ?? node.name ?? TYPE_NAMES[node.type] })),
  ];
}

export function find(all: readonly Findable[], text: string): Findable[] {
  const q = squash(text);
  if (!q) return [];
  const score = (x: Findable) => {
    const t = squash(x.tag);
    return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : squash(x.what).includes(q) || squash(x.id) === q ? 3 : 9;
  };
  return all
    .map((x) => ({ x, s: score(x) }))
    .filter((h) => h.s < 9)
    .sort((a, b) => a.s - b.s || a.x.tag.length - b.x.tag.length)
    .map((h) => h.x);
}
