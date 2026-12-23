/** Compare a document with what came back from a file. Items pair up by tag, then by place. */
import { ratingLines, type OneLine } from '@openline3d/core';

export interface Difference {
  nodes: number;
  edges: number;
  /** items with the same tag and the same type */
  types: number;
  /** connections with the same two ends, direction and port */
  links: number;
  /** items in a lineup of the same kind, together with the same others */
  homes: number;
  /** items whose printed ratings came back the same */
  ratings: number;
  faults: string[];
}

/** What stands on our own sheet for a node, as it comes back from a PDF. */
const printed = (n: OneLine['nodes'][number]) => {
  const r = n.rating ?? {};
  return {
    v: r.v,
    vSecondary: ['transformer', 'pdu'].includes(n.type) ? r.vSecondary : undefined,
    kw: n.type === 'pdu' ? undefined : r.kw,
    phases: ['bus', 'utility', 'generator', 'transformer'].includes(n.type) ? r.phases : undefined,
    wires: ['bus', 'utility', 'generator', 'transformer'].includes(n.type) ? r.wires : undefined,
    normal: n.normal === 'open',
    starter: n.params?.starter === true,
  };
};
/** What the attributes of a DXF and the columns of a CSV carry on top. */
const carried = (n: OneLine['nodes'][number]) => ({ ...n.rating, normal: n.normal, starter: n.params?.starter, role: n.role, load: n.load, name: n.name, room: n.room });

export function compare(a: OneLine, b: OneLine, kind: 'pdf' | 'dxf' | 'csv' = 'pdf'): Difference {
  const tag = (n: OneLine['nodes'][number]) => (n.tag ?? n.id).toUpperCase().replace(/\s+/g, ' ');
  const faults: string[] = [];
  const left = new Map<string, OneLine['nodes']>();
  for (const n of b.nodes) left.set(tag(n), [...(left.get(tag(n)) ?? []), n]);
  const pair = new Map<string, string>();
  let types = 0;
  for (const n of a.nodes) {
    const q = left.get(tag(n))?.shift();
    if (!q) {
      faults.push(`missing ${n.type} ${tag(n)}`);
      continue;
    }
    pair.set(n.id, q.id);
    if (q.type === n.type) types++;
    else faults.push(`${tag(n)} is a ${n.type} and came back as ${q.type}`);
  }
  for (const list of left.values()) for (const n of list) faults.push(`extra ${n.type} ${tag(n)}`);
  const key = (from: string | undefined, to: string | undefined, port?: string) => `${from} > ${to}${port ? `:${port}` : ''}`;
  const got = new Set(b.edges.map((e) => key(e.from, e.to, e.port)));
  let links = 0;
  for (const e of a.edges) {
    const k = key(pair.get(e.from), pair.get(e.to), e.port);
    if (got.delete(k)) links++;
    else faults.push(`missing connection ${key(e.from, e.to, e.port)}`);
  }
  for (const k of got) faults.push(`extra connection ${k}`);
  const lineup = (d: OneLine, id?: string) => d.assemblies.find((x) => x.id === id)?.kind;
  const back = new Map(b.nodes.map((n) => [n.id, n]));
  const homeOf = new Map<string, string>();
  let homes = 0;
  let ratings = 0;
  for (const n of a.nodes) {
    const q = back.get(pair.get(n.id) ?? '');
    if (!q) continue;
    if (n.in && !homeOf.has(n.in) && q.in) homeOf.set(n.in, q.in);
    if ((n.in ? homeOf.get(n.in) : undefined) === q.in && lineup(a, n.in) === lineup(b, q.in)) homes++;
    else faults.push(`${tag(n)} belongs to ${n.in ?? 'no lineup'} (${lineup(a, n.in)}) and came back in ${q.in ?? 'none'} (${lineup(b, q.in)})`);
    const [p, r] = kind === 'pdf' ? [printed(n), printed(q)] : [carried(n), carried(q)];
    for (const k of new Set([...Object.keys(p), ...Object.keys(r)])) {
      const [x, y] = [p, r].map((o) => (o as Record<string, unknown>)[k]);
      if (x !== y) faults.push(`${tag(n)}: ${k} was ${String(x)} and came back as ${String(y)}`);
    }
    const [want, got] = [new Set(ratingLines(n)), new Set(ratingLines(q))];
    if ([...want].every((l) => got.has(l)) && (n.normal === 'open') === (q.normal === 'open')) ratings++;
    else faults.push(`${tag(n)} had ${[...want].join(', ')} ${n.normal ?? ''} and came back with ${[...got].join(', ')} ${q.normal ?? ''}`);
  }
  const rules = (d: OneLine, name: (id: string) => string) => d.interlocks.map((k) => `${k.max} of ${k.ids.map(name).sort().join(', ')}`).sort();
  const [ka, kb] = [rules(a, (i) => pair.get(i) ?? i), rules(b, (i) => i)];
  if (ka.join() !== kb.join()) faults.push(`interlocks were ${ka.join('; ') || 'none'} and came back as ${kb.join('; ') || 'none'}`);
  const notes = (d: OneLine) => (d.drawing?.notes ?? []).join(' / ');
  if (kind !== 'csv' && notes(a) !== notes(b)) faults.push(`notes were "${notes(a)}" and came back as "${notes(b)}"`);
  return { nodes: a.nodes.length, edges: a.edges.length, types, links, homes, ratings, faults };
}
