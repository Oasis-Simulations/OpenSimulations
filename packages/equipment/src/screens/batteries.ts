import { SWITCHING, type Model } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';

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

/**
 * Whether another source may stand on the output of a UPS, through a device whose position nobody knows:
 * a maintenance bypass, or a tie to the output of another UPS.
 */
export function maybeBeside(s: SessionState, ups: string): boolean {
  const { model, plant, solution } = s;
  const seen = new Set([ups]);
  const todo = model.outgoing.get(ups)!.map((e) => ({ id: e.to, from: 'line' as 'line' | 'load', doubt: false }));
  while (todo.length) {
    const { id, from, doubt } = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const through = SWITCHING.has(model.nodes.get(id)!.node.type);
    if (!through && model.nodes.get(id)!.node.type !== 'bus') continue;
    const known = !through || plant.positionKnown(id);
    if (known && through && plant.state.switches[id] !== 'closed') continue;
    const far = from === 'line' ? 'load' : 'line';
    const unsure = doubt || !known;
    if (unsure && solution.nodes[id]!.terminals[through ? far : 'bus']?.sources.some((x) => x !== ups)) return true;
    if (!through || far === 'load') for (const e of model.outgoing.get(id)!) todo.push({ id: e.to, from: 'line', doubt: unsure });
    if (!through || far === 'line') for (const e of model.incoming.get(id)!) todo.push({ id: e.from, from: 'load', doubt: unsure });
  }
  return false;
}
