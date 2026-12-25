/** The batteries that a one-line draws behind each UPS, and whether they are joined to it. No page and no 3D in here. */
import { SWITCHING, type Model, type Plant } from '@openline3d/core';

export interface Bank {
  /** the battery */
  id: string;
  /** every breaker between it and the UPS */
  path: readonly string[];
}
const banks = new WeakMap<Model, Map<string, Bank[]>>();
/** The batteries behind each UPS, past breakers and DC buses, once for every way to them. A UPS with its battery inside has none. */
export function banksOf(model: Model): ReadonlyMap<string, readonly Bank[]> {
  const had = banks.get(model);
  if (had) return had;
  const all = new Map<string, Bank[]>();
  const walk = (id: string, path: readonly string[], seen: ReadonlySet<string>): Bank[] => {
    const { type } = model.nodes.get(id)!.node;
    if (type === 'battery') return [{ id, path }];
    if (seen.has(id) || (type !== 'bus' && !SWITCHING.has(type))) return [];
    const on = SWITCHING.has(type) ? [...path, id] : path;
    return model.incoming.get(id)!.flatMap((e) => walk(e.from, on, new Set([...seen, id])));
  };
  for (const { node } of model.nodes.values())
    if (node.type === 'ups')
      all.set(
        node.id,
        model.links.filter((l) => l.b === `${node.id}#dc`).flatMap((l) => walk(l.edge.from, [], new Set())),
      );
  banks.set(model, all);
  return all;
}

/**
 * Whether a battery is joined to its UPS by any of its ways; null when nobody knows. One breaker that is known to be
 * open parts a way, whatever the others on it do.
 */
export function joined(ways: readonly (readonly string[])[], plant: Plant): boolean | null {
  const each = ways.map((way) => {
    const known = way.filter((x) => plant.positionKnown(x));
    return known.some((x) => plant.state.switches[x] !== 'closed') ? false : known.length === way.length || null;
  });
  return each.includes(true) || (each.includes(null) ? null : false);
}
