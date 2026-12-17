/**
 * Two sides of a redundant plant are the same circuit twice, and a drafter draws them so: side by
 * side in the same order, or as a mirror image, but one rule for the whole side. This finds which
 * item of one side answers to which item of the other.
 */
import type { Model, OneLineNode } from '@openline3d/core';
import type { Block, Item, Leaf, Piece } from './plan';

/** What to compare: first everything, then only what decides the shape of the circuit. */
const LOOKS: readonly ((n: OneLineNode) => string)[] = [
  (n) => JSON.stringify([n.type, n.role, n.load, n.normal, n.rating?.v, n.rating?.vSecondary, n.rating?.a, n.rating?.kva, n.rating?.kw]),
  (n) => JSON.stringify([n.type, n.role, n.load]),
  (n) => n.type,
];

/**
 * Items of side 0 to items of side `other`, or null when the two sides are not the same circuit.
 * `side` holds 0, 1, 2 for a side and anything between for what belongs to several; `ids` are in
 * the order of their tags, which decides between equals.
 */
export function matchSides(model: Model, ids: readonly string[], side: ReadonlyMap<string, number>, other: number): Map<string, string> | null {
  const of = (id: string) => side.get(id) ?? 0.5;
  const a = ids.filter((i) => of(i) === 0);
  const b = ids.filter((i) => of(i) === other);
  if (!a.length || a.length !== b.length) return null;
  const mine = new Set([...a, ...b]);
  const shared = ids.filter((i) => !mine.has(i));
  const all = [...a, ...b];
  // what both sides share ties the two pictures together, whichever way its wire runs
  const near = new Map(
    all.map((id) => [
      id,
      [
        ...model.incoming.get(id)!.map((e) => ({ id: e.from, how: mine.has(e.from) ? `in ${e.port ?? ''}` : 'x' })),
        ...model.outgoing.get(id)!.map((e) => ({ id: e.to, how: mine.has(e.to) ? `out ${e.port ?? ''}` : 'x' })),
      ],
    ]),
  );
  for (const look of LOOKS) {
    let color = new Map<string, number>();
    let next = 0;
    const names = new Map<string, number>();
    const paint = (text: string) => names.get(text) ?? names.set(text, next++).get(text)!;
    for (const id of shared) color.set(id, paint(`#${id}`));
    for (const id of all) color.set(id, paint(look(model.nodes.get(id)!.node)));
    const refine = () => {
      let count = new Set(all.map((i) => color.get(i))).size;
      for (;;) {
        const fresh = new Map(color);
        for (const id of all) {
          const around = near
            .get(id)!
            .map((q) => `${q.how}${color.get(q.id)}`)
            .sort()
            .join();
          fresh.set(id, paint(`${color.get(id)}(${around})`));
        }
        color = fresh;
        const now = new Set(all.map((i) => color.get(i))).size;
        if (now === count) return;
        count = now;
      }
    };
    const classes = (list: readonly string[]) => {
      const m = new Map<number, string[]>();
      for (const i of list) (m.get(color.get(i)!) ?? m.set(color.get(i)!, []).get(color.get(i)!)!).push(i);
      return m;
    };
    for (;;) {
      refine();
      const [ca, cb] = [classes(a), classes(b)];
      if (ca.size !== cb.size || [...ca].some(([k, l]) => cb.get(k)?.length !== l.length)) break;
      const open = [...ca].find(([, l]) => l.length > 1);
      if (!open) return new Map([...ca].map(([k, l]) => [l[0]!, cb.get(k)![0]!]));
      // equals: the first by tag on one side answers to the first by tag on the other
      const own = paint(`pair ${open[1][0]}`);
      color.set(open[1][0]!, own);
      color.set(cb.get(open[0])![0]!, own);
    }
  }
  return null;
}

/** The same for blocks and leaves of the plan, in both directions. Null when the blocks do not answer to each other. */
export function matchItems(pairs: ReadonlyMap<string, string>, leaves: readonly Leaf[], pieces: readonly Piece[], model: Model): Map<Item, Item> | null {
  const byNode = new Map<string, Leaf>();
  for (const l of leaves) if (l.node) byNode.set(l.node, l);
  const out = new Map<Item, Item>();
  const join = (x: Item, y: Item): boolean => {
    let [p, q]: [Item | null, Item | null] = [x, y];
    while (p && q && p !== q) {
      const was = out.get(p);
      if (was || out.get(q)) {
        if (was !== q) return false;
        break;
      }
      out.set(p, q).set(q, p);
      [p, q] = [p.parent, q.parent];
    }
    return (p === null) === (q === null);
  };
  for (const [a, b] of pairs) {
    const [x, y] = [byNode.get(a), byNode.get(b)];
    if (!x && !y) continue;
    if (!x || !y || x.kind !== y.kind || !join(x, y)) return null;
  }
  for (const l of leaves) {
    if (l.kind !== 'note' || !l.parent.bar) continue;
    const other = out.get(l.parent) as Block | undefined;
    if (other?.bar?.noteLeaf) out.set(l, other.bar.noteLeaf);
  }
  // wires that pass a row
  const lanes = new Map<string, Leaf[]>();
  for (const q of pieces) if (q.b.leaf.kind === 'lane') (lanes.get(q.edge) ?? lanes.set(q.edge, []).get(q.edge)!).push(q.b.leaf);
  const key = (from: string, to: string) => `${from}>${to}`;
  const used = new Map<string, string[]>();
  for (const e of model.edges.values()) (used.get(key(e.from, e.to)) ?? used.set(key(e.from, e.to), []).get(key(e.from, e.to))!).push(e.id);
  for (const e of [...model.edges.values()].sort((p, q) => (p.id < q.id ? -1 : 1))) {
    const [f, t] = [pairs.get(e.from), pairs.get(e.to)];
    if (!f && !t) continue;
    const partner = used.get(key(f ?? e.from, t ?? e.to))?.shift();
    if (!partner) continue;
    const mine = lanes.get(e.id) ?? [];
    for (const l of lanes.get(partner) ?? []) {
      const m = mine.find((x) => x.row === l.row);
      if (m && !out.has(m) && !out.has(l)) out.set(m, l).set(l, m);
    }
  }
  return out;
}
