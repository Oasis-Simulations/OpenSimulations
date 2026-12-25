import type { Model } from '@openline3d/core';

const name = (model: Model, id: string) => {
  const n = model.nodes.get(id);
  // a lineup is the name a worker knows, not the bus bar inside it
  return n ? (n.node.type === 'bus' && n.assembly && model.assemblies.get(n.assembly)?.tag) || n.tag : id;
};

/** Tags of what supplies `id`, for the "FED FROM" line of a nameplate. */
export const fedFrom = (model: Model, id: string): string => (model.incoming.get(id) ?? []).map((e) => name(model, e.from)).join(', ');

/** Tags of what `id` supplies. `skip` leaves out devices mounted on the same unit and reads on past them. */
export function feeds(model: Model, id: string, skip: readonly string[] = []): string {
  const seen = new Set<string>([id]);
  const out: string[] = [];
  const walk = (from: string) => {
    for (const e of model.outgoing.get(from) ?? []) {
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      if (skip.includes(e.to)) walk(e.to);
      else out.push(name(model, e.to));
    }
  };
  walk(id);
  return out.join(', ');
}
