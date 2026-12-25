import { amps, kw, kva, volts, type Model } from '@openline3d/core';

/** Upper case text a unit prints on its own labels, taken from the document and nothing else. */
export interface LoadFacts {
  tag: string;
  name: string | null;
  kw: number | null;
  v: number | null;
  hz: number;
  /** "11 kW", "415 V": only what the document gives */
  ratings: string[];
  /** one line per feed: "MDP-A, 52-MD1-A" */
  fedFrom: { port: string | null; text: string }[];
}

export function loadFacts(model: Model, id: string): LoadFacts {
  const n = model.nodes.get(id)!;
  const r = n.node.rating ?? {};
  const v = r.v ?? (n.vLine > 0 ? n.vLine : null);
  const ratings: string[] = [];
  if (r.kw) ratings.push(kw(r.kw));
  if (r.kva) ratings.push(kva(r.kva));
  if (r.a) ratings.push(amps(r.a));
  if (v) ratings.push(volts(v));
  const fedFrom = (model.incoming.get(id) ?? []).map((e) => {
    const f = model.nodes.get(e.from)!;
    const lineup = f.assembly ? model.assemblies.get(f.assembly)?.tag : undefined;
    return { port: e.port ?? null, text: lineup && lineup !== f.tag ? `${lineup}, ${f.tag}` : f.tag };
  });
  return { tag: n.tag, name: n.node.name ?? null, kw: r.kw ?? null, v, hz: model.doc.hz, ratings, fedFrom };
}
