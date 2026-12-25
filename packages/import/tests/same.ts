/** Compare a document with what came back from a file. Items pair up by tag, then by place. */
import { ratingLines, type OneLine } from '@openline3d/core';

type Item = OneLine['nodes'][number];
const SWITCHING: readonly Item['type'][] = ['breaker', 'switch', 'fuse'];

/** What stands on our own sheet for a node, as it comes back from a PDF. */
const printed = (n: Item) => {
  const r = n.rating ?? {};
  return {
    v: r.v,
    vSecondary: ['transformer', 'pdu'].includes(n.type) ? r.vSecondary : undefined,
    kw: n.type === 'pdu' ? undefined : r.kw,
    ka: n.type === 'transformer' ? undefined : r.ka,
    phases: ['bus', 'utility', 'generator', 'transformer'].includes(n.type) ? r.phases : undefined,
    wires: ['bus', 'utility', 'generator', 'transformer'].includes(n.type) ? r.wires : undefined,
    normal: n.normal === 'open',
    starter: n.params?.starter === true,
  };
};
/** What the attributes of a DXF and the columns of a CSV carry on top. */
const carried = (n: Item) => ({ ...n.rating, normal: n.normal, starter: n.params?.starter, role: n.role, load: n.load, name: n.name, room: n.room });

/**
 * What a drawing changes by itself. A bus on it also shows the ratings of its lineup, so it may
 * gain exactly those. The words beside a switching device leave out its voltage, so a PDF may
 * lose that. Everything else that is lost, gained or changed is a fault.
 */
function asDrawn(n: Item, q: Item, home: OneLine['assemblies'][number] | undefined, kind: 'pdf' | 'dxf'): Item {
  const rating = { ...q.rating };
  if (n.type === 'bus') for (const k of ['v', 'a', 'ka', 'phases', 'wires'] as const) if (n.rating?.[k] === undefined && rating[k] === home?.rating?.[k]) delete rating[k];
  if (kind === 'pdf' && SWITCHING.includes(n.type) && rating.v === undefined && n.rating?.v !== undefined) rating.v = n.rating.v;
  return { ...q, rating };
}

/**
 * Each connection has to come back as often as it was there, with the same two ends, direction and
 * port. Each lineup has to come back as one lineup of the same kind with the same items; its id may
 * be another.
 */
export function compare(a: OneLine, b: OneLine, kind: 'pdf' | 'dxf' | 'csv'): { faults: string[] } {
  const tag = (n: Item) => (n.tag ?? n.id).toUpperCase().replace(/\s+/g, ' ');
  const faults: string[] = [];
  const left = new Map<string, OneLine['nodes']>();
  for (const n of b.nodes) left.set(tag(n), [...(left.get(tag(n)) ?? []), n]);
  const pair = new Map<string, string>();
  for (const n of a.nodes) {
    const q = left.get(tag(n))?.shift();
    if (!q) {
      faults.push(`missing ${n.type} ${tag(n)}`);
      continue;
    }
    pair.set(n.id, q.id);
    if (q.type !== n.type) faults.push(`${tag(n)} is a ${n.type} and came back as ${q.type}`);
  }
  for (const list of left.values()) for (const n of list) faults.push(`extra ${n.type} ${tag(n)}`);
  const key = (from: string | undefined, to: string | undefined, port?: string) => `${from} > ${to}${port ? `:${port}` : ''}`;
  const got = new Map<string, number>();
  for (const e of b.edges) got.set(key(e.from, e.to, e.port), (got.get(key(e.from, e.to, e.port)) ?? 0) + 1);
  for (const e of a.edges) {
    const k = key(pair.get(e.from), pair.get(e.to), e.port);
    const n = got.get(k) ?? 0;
    if (n) got.set(k, n - 1);
    else faults.push(`missing connection ${key(e.from, e.to, e.port)}`);
  }
  for (const [k, n] of got) if (n) faults.push(`extra connection ${k}${n > 1 ? `, ${n} times` : ''}`);
  const lineup = (d: OneLine, id?: string) => d.assemblies.find((x) => x.id === id);
  const back = new Map(b.nodes.map((n) => [n.id, n]));
  const homeOf = new Map<string, string>();
  const taken = new Set<string>();
  for (const n of a.nodes) {
    const q = back.get(pair.get(n.id) ?? '');
    if (!q) continue;
    if (n.in && q.in && !homeOf.has(n.in) && !taken.has(q.in)) {
      homeOf.set(n.in, q.in);
      taken.add(q.in);
    }
    const [home, now] = [lineup(a, n.in), lineup(b, q.in)];
    if ((n.in ? homeOf.get(n.in) : undefined) !== q.in || home?.kind !== now?.kind)
      faults.push(`${tag(n)} belongs to ${n.in ?? 'no lineup'} (${home?.kind}) and came back in ${q.in ?? 'none'} (${now?.kind})`);
    const m = kind === 'csv' ? q : asDrawn(n, q, home, kind);
    const [p, r] = kind === 'pdf' ? [printed(n), printed(m)] : [carried(n), carried(m)];
    for (const k of new Set([...Object.keys(p), ...Object.keys(r)])) {
      const [x, y] = [p, r].map((o) => (o as Record<string, unknown>)[k]);
      if (x !== y) faults.push(`${tag(n)}: ${k} was ${String(x)} and came back as ${String(y)}`);
    }
    const [want, have] = [ratingLines(n).join(', '), ratingLines(m).join(', ')];
    if (want !== have) faults.push(`${tag(n)} had ${want || 'no rating'} and came back with ${have || 'none'}`);
  }
  const rules = (d: OneLine, name: (id: string) => string) => d.interlocks.map((k) => `${k.max} of ${k.ids.map(name).sort().join(', ')}`).sort();
  const [ka, kb] = [rules(a, (i) => pair.get(i) ?? i), rules(b, (i) => i)];
  if (ka.join() !== kb.join()) faults.push(`interlocks were ${ka.join('; ') || 'none'} and came back as ${kb.join('; ') || 'none'}`);
  const notes = (d: OneLine) => JSON.stringify(d.drawing?.notes ?? []);
  if (kind !== 'csv' && notes(a) !== notes(b)) faults.push(`notes were ${notes(a)} and came back as ${notes(b)}`);
  return { faults };
}
