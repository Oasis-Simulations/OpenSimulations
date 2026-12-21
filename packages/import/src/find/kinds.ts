/**
 * The shape of a symbol against its tag and its size. Two rings are a transformer on most sheets
 * and a generator on some; `GEN-L01, 45 kW` beside them settles it. What the words settle is still
 * asked, and what they only make doubtful is asked as well.
 */
import { TYPE_NAMES, type NodeType } from '@openline3d/core';
import { asTag, misfit, read, tagKind } from '../grammar';
import type { Graph, Vertex } from './graph';

/** Shapes that offices use for more than one kind of equipment. */
const LOOSE: ReadonlySet<string> = new Set(['transformer', 'generator', 'utility', 'load', 'box']);
/** A breaker carries the name of what it feeds, and a bus that of its lineup. */
const NAMED_FOR_OTHERS: ReadonlySet<string> = new Set(['breaker', 'switch', 'fuse', 'bus', 'aux', 'end']);
/** The bare tip of a wire: `TO PANEL LP-1` is no symbol, and its name is read where ends are named. */
const TIPS: ReadonlySet<string> = new Set(['wire-end', 'terminal', 'arrow', 'arrowhead', 'blank-end']);
const BOARD: ReadonlySet<string> = new Set(['bus', 'panel']);

const DISCONNECT = /\b(DISCONNECT|DISC\.?\s*SW\w*|SAFETY\s+SWITCH|FUSED\s+SWITCH)\b/i;
const BREAKER = /\b(BREAKER|BKR|MCCB|MCB|ACB|VCB|C\/B|CB\d*|\d+\s?A[TF])\b/i;

const lines = (x: Vertex) => [...x.sym.words, ...x.text];

/** Why each symbol is doubtful, by its place in the graph. */
export function nameKinds(g: Graph): Map<number, string> {
  const doubts = new Map<number, string>();
  g.v.forEach((x, i) => {
    const s = x.sym;
    // a box with one stroke is a breaker in some offices and a fused disconnect in others
    if (!x.gone && s.what === 'slashed-box') {
      const text = lines(x)
        .map((l) => l.s)
        .join(' ');
      if (DISCONNECT.test(text) && !BREAKER.test(text)) x.sym = { ...s, kind: 'switch' };
    }
    if (x.gone || x.made || NAMED_FOR_OTHERS.has(s.kind) || TIPS.has(s.what)) return;
    const type = s.kind as NodeType | 'box';
    const tag = s.placed?.attrs.TAG ?? lines(x).map((l) => asTag(l.s)).find((t) => t.sure > 0.7 && tagKind(t.tag))?.tag; // prettier-ignore
    const said = tag ? tagKind(tag) : null;
    const r = read(
      lines(x)
        .map((l) => l.s)
        .join(' ; '),
    ).rating;
    const odd = type === 'box' ? null : misfit(type, r);
    if (!said || said === type || (BOARD.has(said) && (BOARD.has(type) || type === 'load' || type === 'box'))) {
      if (odd && !said) doubts.set(i, odd);
      return;
    }
    const was = type === 'box' ? 'box' : TYPE_NAMES[type].toLowerCase();
    // a CAD block that says what it is was named by a person, and so was its tag
    if (!s.placed && LOOSE.has(type) && !BOARD.has(said) && !misfit(said, r)) {
      x.sym = { ...s, kind: said, load: undefined, sure: 0.7 };
      doubts.set(i, `its shape looks like a ${was}, and its name ${tag}${odd ? ' and its size say' : ' says'} ${TYPE_NAMES[said].toLowerCase()}`);
    } else doubts.set(i, `its name ${tag} says ${TYPE_NAMES[said].toLowerCase()}${odd ? `, and ${odd}` : ''}`);
  });
  return doubts;
}
