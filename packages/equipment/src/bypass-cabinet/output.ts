/** Which bus the meter on the front of the cabinet reads, and what is printed over it. */
import type { Model } from '@openline3d/core';
import { shortTag } from '../ups/head';

/** The buses that supply equipment outside the cabinet. One that only feeds what comes back in, such as the UPS, is an input. */
export function outputBuses(model: Model, ids: readonly string[]): string[] {
  const inHere = new Set(ids);
  const isBus = (id: string) => model.nodes.get(id)!.node.type === 'bus';
  /** everything that `starts` feed, without going past what `stop` names */
  const fed = (starts: readonly string[], stop: (id: string) => boolean) => {
    const seen = new Set(starts);
    for (const id of seen) if (!stop(id)) for (const e of model.outgoing.get(id)!) seen.add(e.to);
    return [...seen];
  };
  return ids.filter(isBus).filter((bus) =>
    fed([bus], (id) => !inHere.has(id) || (id !== bus && isBus(id)))
      .filter((id) => !inHere.has(id))
      .some((id) => !fed([id], (x) => inHere.has(x)).some((x) => inHere.has(x))),
  );
}

/** With one output bus the meter is the output meter. Else it bears the tag of what it reads. */
export function meterOf(model: Model, ids: readonly string[]): { id: string; label: string } {
  const out = outputBuses(model, ids);
  const id = out[0] ?? ids.find((x) => model.nodes.get(x)!.node.type === 'bus') ?? ids[0]!;
  return { id, label: out.length === 1 ? 'OUTPUT METER' : `METER ${shortTag(model.nodes.get(id)!.tag, 14)}` };
}
