/**
 * Names that no drawing gives. A person who stands before a unit looks for the name on its sign, so a
 * name that was made here carries a mark for as long as nobody typed a better one.
 */
import type { Assembly, OneLine, OneLineNode } from '@openline3d/core';

/** Stands behind a name that is not on the drawing. */
export const NO_TAG = ' (no tag)';
export const marked = (id: string) => `${id.slice(0, 64 - NO_TAG.length)}${NO_TAG}`;
export const isMarked = (tag: string | undefined) => !!tag?.endsWith(NO_TAG);

/** The start of an id that a reader makes for a lineup without a name. */
export const LINEUP = 'LINEUP';
const MADE = new RegExp(`^${LINEUP}-\\d+(-\\d+)?$`);
/** What a lineup with a name on the drawing gets: the tag is left out where the id says the same, but not where the id looks made up. */
export const lineupTag = (id: string, tag: string) => (tag && (tag !== id || MADE.test(id)) ? { tag: tag.slice(0, 64) } : {});

/**
 * A lineup without a name of its own has the name of its one bus, or of the one board in it.
 * `nameless` are the items whose own name was made here as well.
 */
export function nameLineups({ nodes, assemblies }: Pick<OneLine, 'nodes' | 'assemblies'>, nameless: ReadonlySet<string> = new Set()): Assembly[] {
  const own = new Map<string, OneLineNode[]>();
  for (const n of nodes) if (n.in) own.set(n.in, [...(own.get(n.in) ?? []), n]);
  return assemblies.map((a) => {
    if (!MADE.test(a.id) || (a.tag && !isMarked(a.tag))) return a;
    const inside = own.get(a.id) ?? [];
    const buses = inside.filter((n) => n.type === 'bus');
    const boards = inside.filter((n) => n.type === 'panel');
    const one = buses.length ? (buses.length === 1 ? buses[0] : undefined) : boards.length === 1 ? boards[0] : undefined;
    const name = one && !isMarked(one.tag) && (one.tag || !nameless.has(one.id)) ? (one.tag ?? one.id) : undefined;
    const tag = name ?? marked(a.id);
    return tag === a.tag ? a : { ...a, tag };
  });
}
