/** What follows from a correction, so that a person does not have to know it and do it by hand. */
import type { OneLine, OneLineNode } from '@openline3d/core';
import type { ImportResult } from '@openline3d/import';
import { fedBy, isSource, turnFed } from '@openline3d/import/direction';
import { marked, nameLineups } from '@openline3d/import/names';
import { freeInput, isClear } from './checklist';

type Read = Pick<ImportResult, 'doc' | 'issues' | 'alone'>;

/** The draft after a change, a sentence about what else changed with it, and the connections that were turned for it. */
export interface Followed {
  doc: OneLine;
  said: string;
  turned: string[];
}
const changed = (was: OneLine, now: OneLine) => now.edges.filter((e, i) => e !== was.edges[i]).map((e) => e.id);

/** The draft after a change by hand. */
export function follow(was: OneLine, now: OneLine, read: Read): Followed {
  const before = new Map(was.nodes.map((n) => [n.id, n]));
  // a symbol that turns out to be a source: what ran into it runs out of it
  const became = new Set(now.nodes.filter((n) => isSource(n) && before.has(n.id) && !isSource(before.get(n.id))).map((n) => n.id));
  const { net, turned } = became.size ? turnFed(now, became) : { net: now, turned: [] };
  return { doc: settle(named(net, read), read), said: turned.map((t) => t.text).join(' '), turned: changed(now, net) };
}

export function turn(doc: OneLine, id: string, read: Read): Followed {
  const { net, turned } = turnFed(doc, new Set([id]));
  const said = turned.length
    ? turned.map((t) => t.text).join(' ')
    : 'The connection was not turned, because it is not clear how far. Remove it in the drawing and draw it again from the source.';
  return { doc: settle(net, read), said, turned: changed(doc, net) };
}

/** A lineup without a name on the drawing takes the name that its one bus or board has now. */
function named(doc: OneLine, { issues }: Read): OneLine {
  const nameless = new Set(issues.filter((i) => i.code === 'no-tag').flatMap((i) => i.ids));
  const assemblies = nameLineups(doc, nameless);
  return assemblies.some((a, i) => a !== doc.assemblies[i]) ? { ...doc, assemblies } : doc;
}

/** Items that were in doubt only because no source reached them are clear once one does. */
function settle(doc: OneLine, { alone, doc: read }: Read): OneLine {
  if (!alone) return doc;
  const lowered = new Map(read.nodes.map((n) => [n.id, n.source?.confidence]));
  const fed = fedBy(doc);
  const back = (n: OneLineNode) => {
    const sure = alone[n.id];
    return sure !== undefined && fed.has(n.id) && !isClear(n.source?.confidence) && n.source?.confidence === lowered.get(n.id) && n.source?.confidence !== sure;
  };
  return doc.nodes.some(back) ? { ...doc, nodes: doc.nodes.map((n) => (back(n) ? { ...n, source: { ...n.source, confidence: alone[n.id]! } } : n)) } : doc;
}

/** The power comes from another sheet: a source stands for it, with a name that says so. */
export function feedFromElsewhere(doc: OneLine, head: string, read: Read): OneLine {
  const n = doc.nodes.find((x) => x.id === head);
  if (!n) return doc;
  const ids = new Set([...doc.nodes, ...doc.edges, ...doc.assemblies].map((x) => x.id));
  let k = 1;
  const wire = () => `SOURCE-${k}-to-${head.slice(0, 26)}`;
  while (ids.has(`SOURCE-${k}`) || ids.has(wire())) k++;
  const id = `SOURCE-${k}`;
  const port = freeInput(doc, n);
  const above = Math.max(30, 2.5 * (n.source?.box?.[3] ?? 0));
  const v = n.rating?.v;
  const source: OneLineNode = {
    id,
    type: 'utility',
    tag: marked(id),
    name: 'Power from another drawing',
    ...(v ? { rating: { v } } : {}),
    ...(n.pos ? { pos: { x: n.pos.x, y: n.pos.y - above } } : {}),
  };
  return settle({ ...doc, nodes: [...doc.nodes, source], edges: [...doc.edges, { id: wire(), from: id, to: head, ...(port ? { port } : {}) }] }, read);
}
