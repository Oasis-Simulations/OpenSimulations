import { useEffect, useId, useRef, useState } from 'react';
import type { ExpectState, Procedure } from '@openline3d/core';
import { expectation, useSession } from '@openline3d/session';
import { playProcedure, setProcedures, showTab, startProcedure, takeJson } from '../app/actions';
import { useStudio, useUi } from '../app/studio';
import { download, fileBase } from '../doc/files';
import { resetPlant } from '../dock/Scenarios';
import { Controls } from '../inspector/Controls';
import { ItemLink } from '../inspector/Links';
import { list, tagOf } from '../plant/words';
import { Button, IconButton } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { AlertMark } from '../ui/Marks';
import { useSnug } from '../ui/useMedia';
import { checkText, EXPECT, expectable, expectsOf, kindOf, NOT_MET, partsOf } from './check';
import { strays, wayOn } from './start';

const OWN = 'my-steps';

export function LoadProcedure() {
  const studio = useStudio();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button kind="line" icon="open" onClick={() => input.current!.click()}>
        Load a procedure
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > 2_000_000) return setError(`${file.name} is larger than 2 MB. A procedure is a small JSON file.`);
          setError(null);
          takeJson(studio, file.name, await file.text());
        }}
      />
      {error && (
        <p className="refusal" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function Check() {
  useSession((s) => s.tick);
  const run = useSession((s) => s.procedure)!;
  const studio = useStudio();
  const s = studio.session.getState();
  const parts = partsOf(s, run.step);
  if (!parts.length) return null;
  const met = expectation(s, run.step) === 'met';
  const st = s.plant.state;
  const say = ({ x, met: ok }: (typeof parts)[number]) =>
    checkText(tagOf(s.model, x.id), s.views[x.id]!, x.state, ok, st.ups[x.id]?.mode ?? st.ats[x.id]?.position ?? st.sts[x.id] ?? null);
  const kind = kindOf(run.step);
  // a step can match while something else in the plant is wrong, and then the match alone would mislead
  const critical = s.solution.findings.filter((f) => f.severity === 'critical');
  // most procedures start from the plant as drawn, and somebody may have lost the utility a minute ago
  const way = met && !critical.length ? null : wayOn(s, run.procedure, run.index);
  const again = way === 'normal' && (
    <Button kind="link" title="Every device and source as drawn" onClick={() => resetPlant(studio)}>
      Back to normal
    </Button>
  );
  const before = way !== null && way !== 'normal' && (
    <p className="quiet">
      What step {way.step + 1} asks for is not so now either.{' '}
      <Button kind="link" onClick={() => s.goTo(way.step)}>
        Go to step {way.step + 1}
      </Button>
    </p>
  );
  return (
    <>
      <p className="check" data-met={met && !critical.length} role="status">
        <span className="check-word">{!met ? NOT_MET[kind] : critical.length ? 'This step matches, but the plant has a critical problem' : 'Matches the model'}</span>
        {parts.length === 1 && say(parts[0]!)}
      </p>
      {parts.length > 1 && (
        <ul className="check-parts" aria-label="What the step expects">
          {parts.map((p) => (
            <li key={`${p.x.id} ${p.x.state}`} data-met={p.met}>
              <Icon name={p.met ? 'check' : 'ring'} />
              <span>{say(p)}</span>
            </li>
          ))}
        </ul>
      )}
      {/* for an operation that still has to be done, the way on is not the way back */}
      {!met && !critical.length && kind === 'look' && again}
      {!met && before}
      {critical.length > 0 && (
        <ul className="alerts">
          <li>
            <AlertMark level="critical" />
            <span>
              {critical[0]!.text}{' '}
              <Button kind="link" onClick={() => showTab(studio, 'problems')}>
                {critical.length > 1 ? `Show all ${critical.length} critical problems` : 'Show the problems'}
              </Button>{' '}
              {again}
            </span>
          </li>
        </ul>
      )}
    </>
  );
}

function Player() {
  const { session } = useStudio();
  const run = useSession((s) => s.procedure)!;
  const { goTo, stopProcedure } = session.getState();
  const { procedure, index, step } = run;
  // where the item and the steps share one panel, its controls come to the step
  const snug = useSnug();
  const target = useSession((s) => s.model.nodes.get(step.target)?.node);
  const last = procedure.steps.length - 1;
  return (
    <div className="panel player">
      <div className="player-bar">
        <Button kind="line" icon="left" disabled={index === 0} onClick={() => goTo(index - 1)} title="Previous step (B)">
          Previous
        </Button>
        <Button kind="solid" disabled={index === last} onClick={() => goTo(index + 1)} title="Next step (N)">
          Next
        </Button>
        <span className="num">
          {index + 1} of {procedure.steps.length}
        </span>
        <ItemLink id={step.target} />
        <IconButton icon="close" name="Close the procedure" className="push" onClick={stopProcedure} />
      </div>
      <h3 className="player-title">{step.title}</h3>
      {step.note && <p>{step.note}</p>}
      <Check />
      {snug && target && <Controls node={target} />}
      <ol className="step-list" aria-label={procedure.title}>
        {procedure.steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" aria-current={i === index ? 'step' : undefined} onClick={() => goTo(i)}>
              <span className="num">{i + 1}</span>
              <span>{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="quiet">
        {procedure.title}. {procedure.source ? `Source: ${procedure.source}` : 'The file names no source.'}
        {/[.?!]$/.test(procedure.source ?? '.') ? '' : '.'} This page plays the steps it was given. It does not write or approve them.
      </p>
    </div>
  );
}

/** The steps may be written for the plant as it is drawn. Somebody who switched it a minute ago says where to start. */
function Ask({ id }: { id: string }) {
  const studio = useStudio();
  useSession((s) => s.tick);
  const s = studio.session.getState();
  const title = s.doc.procedures.find((p) => p.id === id)!.title;
  const now = strays(s);
  return (
    <div className="panel" role="group" aria-label="Where to start">
      <h3 className="player-title">{title}</h3>
      <p>
        {now.length
          ? `The plant is not in its normal state now: ${list(now, 4)}. The steps may be written for the plant as it is drawn.`
          : 'The plant is in its normal state now, as it is drawn.'}
      </p>
      <div className="line wrap">
        <Button
          kind="solid"
          icon="play"
          onClick={() => {
            if (now.length) resetPlant(studio);
            playProcedure(studio, id);
          }}
        >
          Start from the normal state
        </Button>
        {now.length > 0 && (
          <Button kind="line" onClick={() => playProcedure(studio, id)}>
            Start from the plant as it is now
          </Button>
        )}
        <Button kind="link" onClick={() => studio.ui.setState({ asked: null })}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The person's own steps: a title and a note they type, at the item they selected. */
function OwnSteps() {
  const studio = useStudio();
  const procedures = useSession((s) => s.doc.procedures);
  // a step stands at an item or a cabinet, not at a line between two
  const selected = useSession((s) => (s.selected && !s.model.edges.has(s.selected) ? s.selected : null));
  const type = useSession((s) => (s.selected ? s.model.nodes.get(s.selected)?.node.type : undefined));
  // what the item is on now can change without its view, as on a transfer switch between two live sources
  useSession((s) => s.tick);
  const model = useSession((s) => s.model);
  // a lineup that the model made from a bus is not in the document, so no step can name it
  const made = !!selected && !!model.assemblies.get(selected)?.inferred;
  const own = procedures.find((p) => p.id === OWN);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [expect, setExpect] = useState<ExpectState | ''>('');
  const listed = useRef<HTMLOListElement>(null);
  // what one item can show means nothing for another kind
  useEffect(() => setExpect(''), [selected]);
  const a = useId();
  const put = (steps: Procedure['steps']) => {
    const rest = procedures.filter((p) => p.id !== OWN);
    return setProcedures(studio, steps.length ? [...rest, { id: OWN, title: own?.title ?? 'My steps', source: 'Written by hand on this page', steps }] : rest);
  };
  const add = () => {
    if (!selected || !title.trim()) return;
    const steps = own?.steps ?? [];
    const n = Math.max(0, ...steps.map((s) => Number(s.id) || 0)) + 1;
    const kept = put([
      ...steps,
      {
        id: String(n),
        target: selected,
        title: title.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(expect && type ? { expect: { id: selected, state: expect } } : {}),
      },
    ]);
    if (!kept) return;
    setTitle('');
    setNote('');
    setExpect('');
    // the list stands above the form, and may have grown out of sight
    requestAnimationFrame(() => listed.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }));
  };
  const now = (state: ExpectState) => expectation(studio.session.getState(), { id: 'now', target: selected!, title: 'now', expect: { id: selected!, state } }) === 'met';
  const move = (i: number, by: number) => {
    const steps = [...own!.steps];
    [steps[i], steps[i + by]] = [steps[i + by]!, steps[i]!];
    put(steps);
  };
  return (
    <section>
      <h3>Write your own steps</h3>
      {own && (
        <ol className="own-steps" ref={listed}>
          {own.steps.map((s, i) => (
            <li key={s.id}>
              <span>
                <ItemLink id={s.target} /> {s.title}
                {expectsOf(s).length > 0 && (
                  <small>
                    Expects{' '}
                    {expectsOf(s)
                      .map((x) => `${x.id === s.target ? '' : `${tagOf(model, x.id)} `}${EXPECT[x.state]}`)
                      .join(', ')}
                  </small>
                )}
              </span>
              <span className="own-tools">
                <IconButton icon="up" name={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton icon="down" name={`Move step ${i + 1} down`} disabled={i === own.steps.length - 1} onClick={() => move(i, 1)} />
                <IconButton icon="trash" name={`Remove step ${i + 1}`} onClick={() => put(own.steps.filter((x) => x !== s))} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {made ? (
        <p className="quiet">The one-line does not name {tagOf(model, selected)}, so a step cannot stand at it. Select its bus or one of its devices.</p>
      ) : selected ? (
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label htmlFor={`${a}t`}>What to do or look at, at {tagOf(model, selected)}</label>
          <input id={`${a}t`} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
          <label htmlFor={`${a}n`}>Note, if you want one</label>
          <input id={`${a}n`} value={note} maxLength={800} onChange={(e) => setNote(e.target.value)} />
          {type ? (
            <>
              <label htmlFor={`${a}e`}>What {tagOf(model, selected)} should show then</label>
              <select id={`${a}e`} value={expect} onChange={(e) => setExpect(e.target.value as ExpectState | '')}>
                <option value="">Nothing to compare</option>
                {expectable(type).map((x) => (
                  <option key={x} value={x}>
                    {EXPECT[x][0]!.toUpperCase() + EXPECT[x].slice(1)}
                    {now(x) && ', as it is now'}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <p className="quiet">A lineup has no single state to compare. Select one of its buses or devices for that.</p>
          )}
          <div className="line">
            <Button type="submit" kind="line" icon="plus" disabled={!title.trim()}>
              Add the selected item as a step
            </Button>
          </div>
        </form>
      ) : (
        <p className="quiet">Select an item in the drawing or the room. Then add it here as a step.</p>
      )}
      {own && (
        <div className="line">
          <Button kind="line" icon="play" onClick={() => startProcedure(studio, OWN)}>
            Play my steps
          </Button>
          <Button
            kind="line"
            icon="export"
            onClick={() => download(`${fileBase(studio.session.getState().doc.name)}-steps.json`, JSON.stringify(own, null, 2), 'application/json')}
          >
            Download as JSON
          </Button>
        </div>
      )}
    </section>
  );
}

export function ProcedurePanel() {
  const studio = useStudio();
  const run = useSession((s) => s.procedure);
  const procedures = useSession((s) => s.doc.procedures);
  const asked = useUi((s) => s.asked);
  if (asked && procedures.some((p) => p.id === asked)) return <Ask id={asked} />;
  if (run) return <Player />;
  const given = procedures.filter((p) => p.id !== OWN);
  return (
    <div className="panel">
      {given.length > 0 ? (
        <ul className="procedures">
          {given.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => startProcedure(studio, p.id)}>
                <Icon name="play" />
                <span>
                  <b>{p.title}</b>
                  <small>
                    {p.steps.length} {p.steps.length === 1 ? 'step' : 'steps'}
                    {p.source && `. ${p.source}`}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">This one-line carries no procedure. Load one, or write your own steps below.</p>
      )}
      <div className="line wrap">
        <LoadProcedure />
      </div>
      <OwnSteps />
    </div>
  );
}
