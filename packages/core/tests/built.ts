import type { NodeType, OneLineInput } from '../src/index';
import { doc } from './helpers';

export type Roll = () => number;
export const pick = <A>(roll: Roll, from: readonly A[]): A => from[Math.floor(roll() * from.length)]!;
type Node = OneLineInput['nodes'][number];
type Edge = [string, string, string?];

/** A plant as somebody would build it, of random size: utilities, sets, transfer switches, UPS with their batteries, a tie, a static switch. */
export function built(roll: Roll): OneLineInput {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const interlocks: NonNullable<OneLineInput['interlocks']> = [];
  const automation: NonNullable<OneLineInput['automation']> = [];
  const add = (id: string, type: NodeType, rest: Partial<Node> = {}) => {
    nodes.push({ id, type, ...rest } as Node);
    return id;
  };
  const load = (from: string, id: string, kw: number) => edges.push([from, add(id, 'load', { rating: { kw } })]);
  const outputs: string[] = [];
  const sides = 1 + Math.floor(roll() * 3);
  for (let i = 0; i < sides; i++) {
    edges.push([add(`U${i}`, 'utility', { rating: { v: 480 } }), add(`M${i}`, 'breaker', { role: 'main' })], [`M${i}`, add(`B${i}`, 'bus')]);
    let top = `B${i}`;
    if (roll() < 0.75) {
      let supply = add(`G${i}`, 'generator', { rating: { v: 480, kw: 1000 } });
      if (roll() < 0.75) {
        edges.push([supply, add(`GB${i}`, 'breaker', { role: 'generator', normal: roll() < 0.85 ? 'open' : 'closed' })]);
        supply = `GB${i}`;
        if (roll() < 0.3) {
          edges.push([supply, `B${i}`]);
          interlocks.push({ id: `k${i}`, kind: 'max-closed', max: 1, ids: [`M${i}`, `GB${i}`] });
        }
      }
      edges.push([top, add(`X${i}`, 'ats'), 'normal'], [supply, `X${i}`, 'emergency'], [`X${i}`, add(`D${i}`, 'bus')]);
      top = `D${i}`;
      load(top, `L${i}`, 100);
    }
    for (let q = Math.floor(roll() * 3); q > 0; q--) {
      const ups = add(`P${i}${q}`, 'ups', { rating: { kw: 300, v: 480 }, params: { runtimeMin: pick(roll, [1, 3, 8]) } });
      edges.push([top, add(`IB${i}${q}`, 'breaker')], [`IB${i}${q}`, ups, 'input'], [ups, add(`O${i}${q}`, 'bus')]);
      if (roll() < 0.4) edges.push([top, ups, 'bypass']);
      if (roll() < 0.5) edges.push([add(`V${i}${q}`, 'battery'), add(`VB${i}${q}`, 'breaker', { role: 'battery' })], [`VB${i}${q}`, ups, 'dc']);
      if (roll() < 0.3) edges.push([top, add(`MB${i}${q}`, 'breaker', { normal: 'open', role: 'bypass' })], [`MB${i}${q}`, `O${i}${q}`]);
      load(`O${i}${q}`, `Q${i}${q}`, 90);
      outputs.push(`O${i}${q}`);
    }
    outputs.push(top);
  }
  if (sides > 1 && roll() < 0.5) {
    edges.push(['B0', add('T', 'breaker', { role: 'tie', normal: 'open' })], ['T', 'B1']);
    if (roll() < 0.7) automation.push({ id: 'mtm', kind: 'main-tie-main', mains: ['M0', 'M1'], tie: 'T', delayS: pick(roll, [0, 2, 7]), returnS: pick(roll, [0, 10, 45]) });
    if (roll() < 0.6) interlocks.push({ id: 'mt', kind: 'max-closed', max: 2, ids: ['M0', 'M1', 'T'] });
  }
  const [a, b] = [pick(roll, outputs), pick(roll, outputs)];
  if (a !== b) {
    edges.push([a, add('Z', 'sts'), 's1'], [b, 'Z', 's2']);
    load('Z', 'ZL', 30);
  }
  return doc(nodes, edges, { interlocks, automation });
}
