import { useEffect, useState } from 'react';
import { kw, type Command, type NodeType, type OneLineNode } from '@openline3d/core';
import { useSession } from '@openline3d/session';
import { useStudio } from '../app/studio';
import { Button } from '../ui/Button';
import { PositionMark } from '../ui/Marks';
import { operationOf } from './commands';
import { powerGiven } from './load';

/** Why the plant refused the last command to this item, from whichever pane it came. */
function Refusal({ id }: { id: string }) {
  const refused = useSession((s) => s.refused);
  if (refused?.id !== id) return null;
  return (
    // the key makes a screen reader say the same refusal twice
    <p className="refusal" role="alert" key={refused.n}>
      {refused.reason.replace(/\.$/, '')}.
    </p>
  );
}

function LoadControls({ node, send }: { node: OneLineNode; send(c: Command): void }) {
  const id = node.id;
  const set = useSession((s) => s.plant.state.loads[id] ?? 0);
  const model = useSession((s) => s.model);
  const [value, setValue] = useState(set);
  useEffect(() => setValue(set), [set]);
  const rated = node.rating?.kw ?? Math.max(set, 100);
  const max = Math.round(rated * 1.5);
  // nobody said how much it takes: the 0 of the plant is no reading
  const text = powerGiven(model, id, value) ? kw(value) : 'not known';
  const step = max > 200 ? 5 : max > 40 ? 1 : 0.5;
  // the plant logs every change, so it hears about the load when the slider is let go
  const commit = () => value !== set && send({ cmd: 'load.set', id, kw: value });
  return (
    <>
      <p className="control-now">
        <span className="control-label">Asks for</span> <output className="num">{text}</output>
      </p>
      {text === 'not known' && <p className="quiet">The one-line gives no power for it. Set one here to try it out.</p>}
      <div className="control-row">
        <input
          type="range"
          className="level"
          min={0}
          max={max}
          step={step}
          value={value}
          aria-label={`Set the load of ${node.tag ?? id} in kW`}
          aria-valuetext={text}
          style={{ '--at': `${(value / max) * 100}%`, '--rated': `${(rated / max) * 100}%` } as React.CSSProperties}
          onChange={(e) => setValue(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
        />
        {node.rating?.kw && value !== rated && (
          <Button kind="link" onClick={() => send({ cmd: 'load.set', id, kw: rated })}>
            Set to rated
          </Button>
        )}
      </div>
    </>
  );
}

const OPERABLE: ReadonlySet<NodeType> = new Set(['breaker', 'switch', 'fuse', 'utility', 'generator', 'ats', 'sts', 'ups', 'load']);
export const operable = (node: OneLineNode) => OPERABLE.has(node.type);

/** The state in a word, then the commands that the plant has for it. Nothing for the kinds it cannot operate. */
export function Controls({ node }: { node: OneLineNode }) {
  const { session } = useStudio();
  // positions, modes and timers change in place, so follow the plant's own counter
  useSession((s) => s.tick);
  const { model, plant } = session.getState();
  const send = (c: Command) => void session.getState().apply(c);
  if (node.type === 'load')
    return (
      <div className="control">
        <LoadControls node={node} send={send} />
        <Refusal id={node.id} />
      </div>
    );
  const op = operationOf(model, plant, node.id);
  if (!op) return null;
  const pos = plant.state.switches[node.id];
  return (
    <div className="control">
      <p className="control-now">
        <span className="control-label">Now</span> {pos && plant.positionKnown(node.id) && <PositionMark position={pos} />}
        <strong>{op.now}</strong>
      </p>
      {op.offers.length > 0 && (
        <div className="control-row">
          {op.offers.map((o) => (
            <Button key={o.text} kind="line" onClick={() => send(o.command)}>
              {o.text}
            </Button>
          ))}
        </div>
      )}
      <Refusal id={node.id} />
      {op.hint && <p className="quiet">{op.hint}</p>}
    </div>
  );
}
