import { Fragment, useState, type ReactNode } from 'react';
import { useSession } from '@openline3d/session';
import { editDocument, select } from '../app/actions';
import { useStudio } from '../app/studio';
import { waysOf } from '../doc/remarks';
import { OnBattery } from '../inspector/Battery';
import { nameOf } from '../plant/words';
import { Button } from '../ui/Button';
import { AlertMark } from '../ui/Marks';
import { remarkText, useTally, type Entry, type Level } from './tally';

const SHOWN = 4;

/** One problem. Each press selects the next of its items. `way` adds where each one is, for items that share a tag. */
function Line({ level, text, ids, way, children }: { level: Level; text: string; ids: readonly string[]; way?: boolean; children?: ReactNode }) {
  const studio = useStudio();
  const { model } = studio.session.getState();
  const known = ids.filter((id) => model.nodes.has(id) || model.assemblies.has(id) || model.edges.has(id));
  const ways = way ? waysOf(model, known) : [];
  const [at, setAt] = useState(0);
  const [all, setAll] = useState(false);
  const selected = useSession((s) => s.selected);
  return (
    <li data-current={(selected && known.includes(selected)) || undefined}>
      <button
        type="button"
        className="problem"
        disabled={!known.length}
        onClick={() => {
          select(studio, known[at % known.length]!);
          setAt((at + 1) % known.length);
        }}
      >
        <AlertMark level={level} />
        <span>{text}</span>
      </button>
      {known.length > 1 && (
        <span className="problem-items">
          {(all ? known : known.slice(0, SHOWN)).map((id, i) => (
            <button key={id} type="button" className="item-link" aria-current={selected === id || undefined} onClick={() => select(studio, id)}>
              <span className="tag">{nameOf(model, id)}</span>
              {way && <small>{ways[i]}</small>}
            </button>
          ))}
          {known.length > SHOWN && (
            <Button kind="link" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `${known.length - SHOWN} more`}
            </Button>
          )}
        </span>
      )}
      {children}
    </li>
  );
}

function List({ of }: { of: readonly Entry[] }) {
  const studio = useStudio();
  return (
    <ul className="problems">
      {of.map((x) => (
        <Line key={x.key} level={x.level} text={x.text} ids={x.ids} way={x.way}>
          {x.check && (
            <Button kind="line" onClick={() => editDocument(studio, false)}>
              Check them in the editor
            </Button>
          )}
        </Line>
      ))}
    </ul>
  );
}

export function Problems() {
  const studio = useStudio();
  const t = useTally();
  const places = [
    ['In the plant as it is switched now', t.plant],
    ['In the one-line', t.drawing],
    ['In the room', t.room],
  ] as const;
  const used = places.filter(([, list]) => list.length > 0);
  return (
    <div className="panel">
      <OnBattery />
      {t.critical + t.warning === 0 && (
        <p className="quiet">
          No problems in the plant, the one-line or the room.
          {t.remarks > 0 && ` ${remarkText(t.remarks)}, which ${t.remarks === 1 ? 'asks' : 'ask'} for nothing:`}
        </p>
      )}
      {used.map(([title, list]) => (
        <Fragment key={title}>
          <h3>{title}</h3>
          <List of={list} />
        </Fragment>
      ))}
      {t.assumptions + t.room.length > 0 && (
        <Button kind="link" onClick={() => studio.ui.setState({ dialog: 'room-notes' })}>
          How this room was made{t.assumptions > 0 && `: ${t.assumptions} ${t.assumptions === 1 ? 'assumption' : 'assumptions'}`}
        </Button>
      )}
    </div>
  );
}
