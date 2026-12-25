/** What these cabinets print on their own plates. From the document and nothing else. */
import type { Model } from '@openline3d/core';
import { volts } from '@openline3d/core';
import { fedFrom, feeds } from '../feeds';

export interface Facts {
  tag: string;
  volts: string | null;
  hz: number;
  fedFrom: string;
  feeds: string;
}
export function factsOf(model: Model, id: string): Facts {
  const n = model.nodes.get(id)!;
  const v = n.node.rating?.v ?? n.vLine;
  return { tag: n.tag, volts: v > 0 ? volts(v) : null, hz: model.doc.hz, fedFrom: fedFrom(model, id), feeds: feeds(model, id) };
}
/** Where a named connection of a device comes from. */
export function sourceOf(model: Model, id: string, port: string): string | null {
  const l = model.links.find((x) => x.b === `${id}#${port}`);
  return l ? (model.nodes.get(l.edge.from)?.tag ?? null) : null;
}
