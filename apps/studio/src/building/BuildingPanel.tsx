import { useMemo, useState } from 'react';
import type { TagMatch } from '@openline3d/bim';
import { useSession } from '@openline3d/session';
import { select } from '../app/actions';
import { useStudio, useUi } from '../app/studio';
import type { BuildingJob } from '../app/ui';
import { tagOf } from '../plant/words';
import { Button } from '../ui/Button';
import { ItemLink } from '../inspector/Links';
import { choose, closeModel, confirmMatch, confirmSure, pickFor, removeMatch } from './flow';

/** At or above this score a tag was found word for word. */
const SURE = 0.85;

export function Progress({ value, text }: { value: number; text: string }) {
  return (
    <div className="progress">
      <progress max={1} value={value} aria-label={text} />
      <p role="status">
        {text} <span className="num">{Math.round(value * 100)}%</span>
      </p>
    </div>
  );
}

function MatchRow({ m, job }: { m: TagMatch; job: BuildingJob }) {
  const studio = useStudio();
  const { session } = studio;
  const [open, setOpen] = useState(false);
  const element = job.building!.elements.find((e) => e.id === m.element);
  return (
    <li className="match">
      <div className="match-head">
        <ItemLink id={m.id} />
        {element?.name !== tagOf(session.getState().model, m.id) && <span className="match-to">{element?.name || 'an element without a name'}</span>}
        {!m.confirmed && (
          <Button kind="line" className="push" onClick={() => confirmMatch(studio, m.id)}>
            Confirm
          </Button>
        )}
      </div>
      <p className="quiet">
        {m.why}{' '}
        <Button kind="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          Change
        </Button>{' '}
        <Button kind="link" onClick={() => removeMatch(studio, m.id)}>
          Take off
        </Button>
      </p>
      {open && <Candidates id={m.id} job={job} />}
    </li>
  );
}

function Candidates({ id, job }: { id: string; job: BuildingJob }) {
  const studio = useStudio();
  // what surely belongs to another unit is no choice for this one
  const taken = new Set(job.matches.filter((m) => m.id === id || m.confirmed || m.score >= SURE).map((m) => m.element));
  const list = (job.result!.candidates[id] ?? []).filter((c) => !taken.has(c.element)).slice(0, 5);
  const byId = useMemo(() => new Map(job.building!.elements.map((e) => [e.id, e])), [job.building]);
  return (
    <div className="candidates">
      {list.length > 0 && (
        <ul>
          {list.map((c) => (
            <li key={c.element}>
              <button
                type="button"
                className="item-link"
                title={c.why}
                onClick={() => {
                  choose(studio, id, c.element, c.why, false, c.score);
                  select(studio, id);
                }}
              >
                <span>{byId.get(c.element)?.name || c.element}</span>
                <small>{[byId.get(c.element)?.type, byId.get(c.element)?.level].filter(Boolean).join(', ')}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button kind="line" icon="target" aria-pressed={job.picking === id} onClick={() => pickFor(studio, job.picking === id ? null : id)}>
        {job.picking === id ? 'Click it in the model, or press here to stop' : 'Choose it in the model'}
      </Button>
    </div>
  );
}

function Missing({ id, job }: { id: string; job: BuildingJob }) {
  const { session } = useStudio();
  return (
    <li className="match">
      <div className="match-head">
        <span className="tag">{tagOf(session.getState().model, id)}</span>
        <span className="quiet">no element</span>
      </div>
      <Candidates id={id} job={job} />
    </li>
  );
}

export function BuildingPanel() {
  const studio = useStudio();
  const job = useUi((s) => s.building);
  const model = useSession((s) => s.model);
  const split = useMemo(() => {
    const matches = job?.matches ?? [];
    const placed = new Set(matches.map((m) => m.id));
    const open = matches.filter((m) => !m.confirmed).sort((a, b) => a.score - b.score);
    // what the matcher did not find, plus what the person took off. A device comes and goes with its lineup
    const found = (job?.result?.matches ?? []).filter((m) => !m.via || placed.has(m.via));
    const missing = [...new Set([...(job?.result?.missing ?? []), ...found.map((m) => m.id)])].filter((id) => !placed.has(id));
    return { open, done: matches.filter((m) => m.confirmed), missing };
  }, [job]);
  if (!job) return null;
  if (job.phase === 'loading')
    return (
      <div className="panel">
        <Progress value={job.progress} text={job.text} />
        <Button kind="line" onClick={() => closeModel(studio)}>
          Stop
        </Button>
      </div>
    );
  if (job.phase === 'error')
    return (
      <div className="panel">
        <p role="alert">
          {job.name} could not be loaded. {job.text}
        </p>
        <p className="quiet">Export it again as IFC4 or GLB, with only the electrical rooms if it is large. The built room still works.</p>
        <div className="line">
          <Button kind="line" onClick={() => studio.ui.setState({ dialog: 'building' })}>
            Choose another file
          </Button>
          <Button kind="link" onClick={() => closeModel(studio)}>
            Close
          </Button>
        </div>
      </div>
    );
  const sure = split.open.filter((m) => m.score >= SURE).length;
  const total = split.open.length + split.done.length + split.missing.length;
  return (
    <div className="panel">
      <p>
        <b>{job.name}</b>. <span className="num">{split.open.length + split.done.length}</span> of <span className="num">{total}</span> units of {model.doc.name} are placed in the
        model. Matches are made by tag, so check them before you trust a state in the room.
      </p>
      <div className="line wrap">
        {sure > 0 && (
          <Button kind="solid" onClick={() => confirmSure(studio, SURE)}>
            Confirm {sure} exact {sure === 1 ? 'match' : 'matches'}
          </Button>
        )}
        <Button kind="line" onClick={() => closeModel(studio)}>
          Remove the model
        </Button>
      </div>
      {split.missing.length > 0 && (
        <>
          <h3>Without an element ({split.missing.length})</h3>
          <ul className="matches">
            {split.missing.map((id) => (
              <Missing key={id} id={id} job={job} />
            ))}
          </ul>
        </>
      )}
      {split.open.length > 0 && (
        <>
          <h3>To check ({split.open.length})</h3>
          <ul className="matches">
            {split.open.map((m) => (
              <MatchRow key={m.id} m={m} job={job} />
            ))}
          </ul>
        </>
      )}
      {split.done.length > 0 && (
        <>
          <h3>Confirmed ({split.done.length})</h3>
          <ul className="matches">
            {split.done.map((m) => (
              <MatchRow key={m.id} m={m} job={job} />
            ))}
          </ul>
        </>
      )}
      {job.building!.notes.length > 0 && (
        <>
          <h3>What the reader left out or guessed</h3>
          <ul className="notes">
            {job.building!.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
