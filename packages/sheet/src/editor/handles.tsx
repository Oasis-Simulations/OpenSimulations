/** The dots of a selected item, from which a new wire is drawn. */
import type { Model, OneLine, PortName, SheetNode } from '@openline3d/core';
import * as edit from '../edit';
import type { XY } from './frame';

export interface Handle {
  id: string;
  side: 'out' | 'in';
  port?: PortName;
  at: XY;
}
/** Dots to connect from: the load side, and each input that is still free. */
export function handlesOf(n: SheetNode, model: Model, doc: OneLine): Handle[] {
  const type = model.nodes.get(n.id)!.node.type;
  const flat = n.dir === 'left' || n.dir === 'right';
  const [hw, hh] = flat ? [n.box[3] / 2, n.box[2] / 2] : [n.box[2] / 2, n.box[3] / 2];
  const upright = n.bar?.dir === 'v';
  const turn = ([x, y]: XY): XY => {
    const [a, b] = upright ? [y, x] : n.dir === 'left' ? [-y, x] : n.dir === 'up' ? [-x, -y] : n.dir === 'right' ? [y, -x] : [x, y];
    return [n.x + a, n.y + b];
  };
  const reach = (upright ? hw : hh) + 10;
  const out: Handle[] = [];
  const source = type === 'utility' || type === 'generator' || type === 'battery';
  if (type !== 'load') out.push({ id: n.id, side: 'out', at: turn([0, reach]) });
  if (source) return out;
  const ports = edit.portsOf(type);
  if (!ports.length) {
    if (type === 'bus' || type === 'panel' || !model.incoming.get(n.id)!.length) out.push({ id: n.id, side: 'in', at: turn([0, -reach]) });
    return out;
  }
  const ins = model.links.filter((l) => l.edge.to === n.id);
  const taken = new Map(ins.map((l) => [l.b.slice(l.b.lastIndexOf('#') + 1), n.taps[l.edge.id]]));
  const spread = type === 'load' ? 10 : type === 'ups' ? 30 : 20;
  // the input that is there already may be on either side; the free one goes opposite
  const used = [...taken].find(([p]) => p !== 'dc')?.[1];
  const usedLeft = used ? turn([-spread, 0])[flat ? 1 : 0] - (flat ? n.y : n.x) > 0 === (flat ? used[1] - n.y : used[0] - n.x) > 0 : false;
  let slot = 0;
  for (const p of ports) {
    if (p === 'dc') {
      if (!taken.has(p)) out.push({ id: n.id, side: 'in', port: p, at: turn([hw + 10, 0]) });
      continue;
    }
    if (taken.has(p)) continue;
    const s = used ? (usedLeft ? 1 : -1) : slot++ ? 1 : -1;
    out.push({ id: n.id, side: 'in', port: p, at: turn([s * spread, -reach]) });
  }
  return type === 'load' && doc.edges.filter((e) => e.to === n.id).length > 1 ? out.filter((h) => h.side === 'out') : out;
}

export function Handles({ n, model, doc, small }: { n: SheetNode; model: Model; doc: OneLine; small: boolean }) {
  return (
    <g aria-hidden="true" className={small ? 'ols-aims' : undefined}>
      {handlesOf(n, model, doc).map((h, i) => (
        <g
          key={i}
          className={`ols-handle ols-${h.side}`}
          data-handle={small ? undefined : i}
          data-node={n.id}
          data-id={small ? n.id : undefined}
          transform={`translate(${h.at[0]} ${h.at[1]})`}
        >
          <title>{h.side === 'out' ? 'Drag to what this feeds' : `Drag to what feeds this${h.port ? `, ${edit.PORT_NAMES[h.port].toLowerCase()}` : ''}`}</title>
          <circle className="ols-hit" r={11} />
          <circle r={small ? 3.5 : 5} />
        </g>
      ))}
    </g>
  );
}
