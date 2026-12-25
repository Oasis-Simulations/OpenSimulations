import { SWITCHING, type Model } from '@openline3d/core';

export interface Bank {
  /** the battery */
  id: string;
  /** every breaker between it and the UPS */
  path: string[];
}
/** Batteries drawn behind the DC connection of a UPS, past breakers and DC buses. Empty when the battery is inside the UPS. */
export function banksOf(model: Model, ups: string): Bank[] {
  const out: Bank[] = [];
  const walk = (id: string, path: string[], seen: ReadonlySet<string>) => {
    if (seen.has(id)) return;
    const { type } = model.nodes.get(id)!.node;
    if (type === 'battery') {
      out.push({ id, path });
      return;
    }
    const breaker = SWITCHING.has(type);
    if (!breaker && type !== 'bus') return;
    const next = new Set(seen).add(id);
    for (const e of model.incoming.get(id) ?? []) walk(e.from, breaker ? [...path, id] : path, next);
  };
  for (const l of model.links) if (l.b === `${ups}#dc`) walk(l.edge.from, [], new Set());
  return out;
}
export const connected = (b: Bank, switches: Readonly<Record<string, string>>) => b.path.every((id) => switches[id] === 'closed');
