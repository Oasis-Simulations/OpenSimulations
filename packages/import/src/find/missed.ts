/**
 * What the reader probably did not see. A symbol that nobody drew the usual way leaves traces: a
 * breaker that feeds nothing, and a name or a size with no item to it. Nothing is made up from
 * these. They go to the person who checks the import, with the item next to them.
 */
import { TYPE_NAMES, type Issue, type NodeType, type OneLineEdge, type OneLineNode } from '@openline3d/core';
import { boxOf, gap, grow, hits, type Box } from '../drawing';
import { asTag, cable, hint, isProse, isTypeWord, read } from '../grammar';
import { plain } from '../limits';
import type { Vertex } from './graph';
import { toBlocks, type Line } from './words';

const DEAD_ON_PURPOSE = /\b(SPARE|SPACE|FUTURE|PROVISION|RESERVED|BLANK|SPD|SURGE|TVSS|GROUND|GND|SHORT ?CIRCUIT(ING)?|TEST)\b/i;
const EQUIPMENT: ReadonlySet<string> = new Set(['transformer', 'generator', 'utility', 'panel', 'ats', 'sts', 'ups', 'pdu', 'load', 'bus']);
/** shapes that are a symbol by themselves; a square or a triangle is often a mark */
const SHAPED: ReadonlySet<string> = new Set(['blade', 'g-circle', 'sine-circle', 'm-circle', 'circle', 'windings', 'two-circles', 'arc', 'arc-and-terminals']);
/** More than this and a person stops reading them one by one. */
const EACH = 40;

export function findMissed(o: {
  nodes: readonly OneLineNode[];
  edges: readonly OneLineEdge[];
  rest: readonly Line[];
  dropped: readonly Vertex[];
  said: ReadonlySet<string>;
  u: number;
}): Issue[] {
  const { nodes, edges, u } = o;
  const issues: Issue[] = [];
  const uses = new Map<string, { into: number; out: number }>();
  const use = (id: string) => uses.get(id) ?? uses.set(id, { into: 0, out: 0 }).get(id)!;
  edges.forEach((e) => {
    use(e.from).out++;
    use(e.to).into++;
  });
  const name = (n: OneLineNode) => n.tag ?? n.id;

  // ---- devices whose far side leads nowhere
  const ends = nodes.filter((n) => {
    if (!['breaker', 'switch', 'fuse', 'transformer', 'ats', 'sts', 'ups', 'pdu', 'bus'].includes(n.type) || o.said.has(n.id)) return false;
    const k = use(n.id);
    if (k.into + k.out === 0 || (k.into && k.out)) return false;
    // a bus without a feeder is told with the sources
    if (n.type === 'bus' && !k.into) return false;
    return !DEAD_ON_PURPOSE.test(`${n.source?.text ?? ''} ${n.name ?? ''} ${name(n)}`);
  });
  const lost = (n: OneLineNode) => (use(n.id).into ? 'feeds' : 'is fed by');
  if (ends.length > EACH)
    issues.push({
      severity: 'warning',
      code: 'dead-end',
      ids: ends.map((n) => n.id),
      text: `${ends.length} devices have a wire on one side only: ${plain(ends.map(name).join(', '), 380)}. What they feed was probably missed. Check them against the drawing.`,
    });
  else
    for (const n of ends)
      issues.push({
        severity: 'warning',
        code: 'dead-end',
        ids: [n.id],
        text: `Nothing was found that ${name(n)} ${lost(n)} (${TYPE_NAMES[n.type].toLowerCase()}). A symbol or a wire may have been missed there.`,
      });

  // ---- names and sizes that belong to nothing
  const boxes = nodes.flatMap((n) =>
    n.source?.box ? [{ n, b: [n.source.box[0], n.source.box[1], n.source.box[0] + n.source.box[2], n.source.box[1] + n.source.box[3]] as Box }] : [],
  );
  if (!boxes.length) return issues;
  const field = grow(boxOf(boxes.flatMap(({ b }) => [[b[0], b[1]] as [number, number], [b[2], b[3]] as [number, number]])), 6 * u);
  const known = new Set(nodes.flatMap((n) => [n.id, n.tag ?? n.id].map((s) => s.toUpperCase())));
  const words = [...new Set([...o.rest, ...o.dropped.flatMap((x) => [...x.sym.words, ...x.text])])].filter(
    (l) => hits(l.box, field) && !l.cable && !cable(l.s) && !isProse(l.s) && l.s.length < 48,
  );
  const seen = new Set<string>();
  const found: { text: string; near: OneLineNode }[] = [];
  for (const b of toBlocks([...words])) {
    const tag = b.lines
      .map((l) => ({ l, t: asTag(l.s) }))
      .find(({ l, t }) => t.sure > 0.75 && !isTypeWord(t.tag) && !known.has(t.tag.toUpperCase()) && (EQUIPMENT.has(hint(l.s)?.type ?? '') || b.lines.length > 1));
    const sizes = b.lines.map((l) => read(l.s)).filter((r) => r.share > 0.6);
    const size = sizes.some((r) => (r.rating.a && r.rating.poles) || r.rating.kva || r.rating.kw || r.hp);
    const kind = b.lines.some((l) => EQUIPMENT.has(hint(l.s)?.type ?? '') && (hint(l.s)?.sure ?? 0) >= 0.6);
    if (!(tag ? size || kind : size)) continue;
    const text = plain(b.lines.map((l) => l.s).join(' '), 80);
    if (seen.has(text)) continue;
    seen.add(text);
    const near = boxes.reduce((p, q) => (gap(q.b, b.box) < gap(p.b, b.box) ? q : p)).n;
    found.push({ text, near });
  }
  if (found.length > EACH)
    issues.push({
      severity: 'warning',
      code: 'missed-text',
      ids: [],
      text: `${found.length} names or sizes on the page belong to no item: ${plain(found.map((f) => f.text).join('; '), 380)}. Symbols were probably missed.`,
    });
  else
    for (const f of found)
      issues.push({
        severity: 'warning',
        code: 'missed-text',
        ids: [f.near.id],
        text: `"${f.text}" stands near ${name(f.near)} and belongs to no item that was found. A symbol may have been missed there.`,
      });

  // ---- symbols that were seen, and left out because no wire was found on them
  const alone = o.dropped.filter(
    // a small arc can be anything
    (x) =>
      SHAPED.has(x.sym.what) &&
      (x.sym.what !== 'arc' || x.sym.sure > 0.6) &&
      !DEAD_ON_PURPOSE.test([...x.sym.words, ...x.text].map((l) => l.s).join(' ')) &&
      !boxes.some(({ b }) => gap(b, x.sym.box) < 0.3 * u),
  );
  const beside = alone.flatMap((x) => {
    const near = boxes.reduce((p, q) => (gap(q.b, x.sym.box) < gap(p.b, x.sym.box) ? q : p));
    // a legend stands apart from the circuit
    return gap(near.b, x.sym.box) < 9 * u ? [{ x, near: near.n }] : [];
  });
  if (beside.length <= EACH)
    for (const { x, near } of beside)
      issues.push({
        severity: 'warning',
        code: 'missed-symbol',
        ids: [near.id],
        text: `${x.sym.kind === 'box' || x.sym.kind === 'aux' ? 'A circle' : `A symbol like a ${TYPE_NAMES[x.sym.kind as NodeType].toLowerCase()}`} near ${name(near)} was left out, because no wire was found on it. Look at the drawing there.`,
      });
  return issues;
}
