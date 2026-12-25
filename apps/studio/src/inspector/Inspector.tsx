import { useMemo, type ReactNode } from 'react';
import { amps, ASSEMBLY_NAMES, describe, kw, TYPE_NAMES, type AssemblyInfo, type NodeInfo, type OneLineEdge } from '@openline3d/core';
import { useEdge, useNode, useSession, type NodeView } from '@openline3d/session';
import { editDocument, patchDocument, select, showTab } from '../app/actions';
import { useStudio } from '../app/studio';
import { confirmReadings, originalOf, settleReviewed, uncheckedOf } from '../doc/remarks';
import { useTally } from '../dock/tally';
import { explain, livePaths } from '../plant/reason';
import { ageText, BACKFED, list, markOf, nameOf, PORT_WORDS, POSITION_WORDS, tagOf } from '../plant/words';
import { Button, IconButton } from '../ui/Button';
import { AlertMark, PositionMark, ToneMark } from '../ui/Marks';
import { positionText } from './commands';
import { Controls } from './Controls';
import { groupWord, lineupReason } from './lineup';
import { Ends, ItemLink, neighbours } from './Links';
import { currentText } from './load';
import { Readings, Row } from './Readings';
import { Shown } from './Shown';

/** A number and its unit stay on one line. */
const ratings = (r: readonly string[]) => r.map((x) => x.replaceAll(' ', '\u00a0')).join(', ');

/** What is selected, its ratings, and the way out of the selection. */
function Head({ tag, note }: { tag: string; note?: string }) {
  const studio = useStudio();
  return (
    <div className="ins-head">
      <h2 aria-live="polite">{tag}</h2>
      {note && <span className="num">{note}</span>}
      <IconButton icon="close" name="Clear the selection (Esc)" className="push" onClick={() => select(studio, null)} />
    </div>
  );
}

function Word({ tone, children }: { tone: NodeView['tone']; children: ReactNode }) {
  return (
    <p className="ins-word">
      <ToneMark tone={tone} size={14} />
      {children}
    </p>
  );
}

export function ModelNote() {
  return <p className="model-note">Simulation only. The model cannot measure voltage or establish safe working conditions.</p>;
}

/** Line side and load side of a switching device, each on its own row. */
function Sides({ v }: { v: NodeView }) {
  const { session } = useStudio();
  const s = session.getState();
  return (
    <ul className="sides">
      {(['line', 'load'] as const).map((side) => {
        const state = side === 'line' ? v.lineState : v.loadState;
        const from = state === 'live' ? list(livePaths(s, v.id, side).map((p) => tagOf(s.model, p.source))) : '';
        const behind = side === 'load' && v.loadBackfed;
        return (
          <li key={side}>
            <ToneMark tone={behind ? 'backfeed' : state} />
            <b>{side === 'line' ? 'Line side' : 'Load side'}</b>
            <span>{state === 'dead' ? 'de-energized' : behind ? `${BACKFED}${from && `, by ${from}`}` : `${state}${from && ` from ${from}`}`}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Locks and a label as another system reports them. A count, never a meaning. */
function Reported({ lockCount, label }: { lockCount: number; label: string | null }) {
  if (!lockCount && !label) return null;
  return (
    <p className="feed-note">
      {lockCount > 0 && <>The feed reports {lockCount === 1 ? '1 lock' : `${lockCount} locks`}. </>}
      {label && <>Label from the feed: "{label}"</>}
    </p>
  );
}

/** What the feed says of an item, as a word of its own: while the plant settles the state above it can still be another one. */
function FeedNote({ v }: { v: NodeView }) {
  const ext = useSession((s) => s.external[v.id]);
  const said = [ext?.state && { energized: 'energized', dead: 'de-energized', unknown: 'unknown' }[ext.state], ext?.position && POSITION_WORDS[ext.position].toLowerCase()]
    .filter(Boolean)
    .join(', ');
  if (v.from !== 'feed') return <Reported lockCount={v.lockCount} label={v.feedLabel} />;
  const age = v.at ? ageText(Math.max(0, (Date.now() - Date.parse(v.at)) / 1000)) : null;
  return (
    <>
      <p className="feed-note">
        From the live feed{said && `: ${said}`}
        {age ? `, reading ${age}` : ''}.
      </p>
      <Reported lockCount={v.lockCount} label={v.feedLabel} />
    </>
  );
}

function Alerts({ ids }: { ids: readonly string[] }) {
  const studio = useStudio();
  const { plant, drawing } = useTally();
  // what the reader was not sure of has a note and buttons of its own, and some findings are the reason itself
  const mine = [...plant.filter((x) => !x.said), ...drawing.filter((x) => x.level !== 'info' && !x.check)].filter((f) => f.ids.some((id) => ids.includes(id)));
  if (!mine.length) return null;
  return (
    <ul className="alerts">
      <li>
        <AlertMark level={mine[0]!.level} />
        <span>
          {mine[0]!.text}{' '}
          {mine.length > 1 && (
            <Button kind="link" onClick={() => showTab(studio, 'problems')}>
              {mine.length - 1} more
            </Button>
          )}
        </span>
      </li>
    </ul>
  );
}

/** The reader of the drawing was not sure of this item, and nobody has looked since. */
function ReadingNote({ ids }: { ids: readonly string[] }) {
  const studio = useStudio();
  const doc = useSession((s) => s.doc);
  const mine = useMemo(() => uncheckedOf(doc).filter((x) => ids.includes(x.id)), [doc, ids]);
  if (!mine.length) return null;
  const { text, confidence } = mine[0]!;
  return (
    <div className="reading-note">
      <p>
        Not checked: the reader of the {originalOf(doc)} was {Math.round(confidence * 100)}% sure of this{text ? <>, from the text "{text.slice(0, 80)}"</> : ''}. Compare it with
        the {originalOf(doc)}.
      </p>
      <Button kind="line" onClick={() => patchDocument(studio, (d) => settleReviewed(confirmReadings(d, new Set(ids))))}>
        It is right
      </Button>
      {/* a frame has no editor */}
      {!studio.embed && (
        <>
          {' '}
          <Button kind="link" onClick={() => editDocument(studio, false)}>
            Correct it
          </Button>
        </>
      )}
    </div>
  );
}

function NodeInspector({ info }: { info: NodeInfo }) {
  const { session } = useStudio();
  const v = useNode(info.node.id)!;
  // the reason changes with the solution and with a generator's or transfer switch's own steps
  useSession((s) => s.tick);
  const s = session.getState();
  const d = describe(s.model, v.id)!;
  const e = explain(s, v);
  const ends = neighbours(s.model, v.id);
  const asm = info.assembly ? s.model.assemblies.get(info.assembly) : undefined;
  return (
    <div className="inspector" data-fixed={v.operate === null || undefined}>
      <section className="ins-state">
        <Head tag={d.tag} note={ratings(d.ratings)} />
        <Word tone={markOf(v)}>
          <strong>{e.word === 'De-energized' ? 'De-energized in the model' : e.word}</strong>
          {v.position && (
            <span className="ins-pos">
              {v.positionKnown && <PositionMark position={v.position} />} {positionText(v)}
            </span>
          )}
        </Word>
        <p className="ins-what">
          {d.title}
          {asm && (
            <>
              {', in '}
              <ItemLink id={asm.id} />
            </>
          )}
        </p>
        <p className="ins-reason">{e.reason}</p>
        <FeedNote v={v} />
        <Shown id={v.id} />
        <ReadingNote ids={[v.id]} />
        <Alerts ids={[v.id]} />
      </section>
      <section className="ins-read" aria-label="Readings">
        {v.position && <Sides v={v} />}
        <Readings node={info.node} />
      </section>
      <section className="ins-ends">
        <Ends
          title="Fed from"
          ends={ends.from}
          none={info.node.type === 'utility' || info.node.type === 'generator' || info.node.type === 'battery' ? 'It is a source.' : 'Nothing in the one-line.'}
        />
        <Ends title="Feeds" ends={ends.to} none={info.node.type === 'load' ? 'It is a load.' : 'Nothing in the one-line.'} />
      </section>
      {v.operate !== null && (
        <section className="ins-controls" aria-label="Controls">
          <Controls node={info.node} />
        </section>
      )}
      <ModelNote />
    </div>
  );
}

const EDGE_NAMES = { cable: 'Cable', busway: 'Busway', bus: 'Bus connection' } as const;

/** A line of the drawing: what it connects, and what runs in it. */
function EdgeInspector({ e }: { e: OneLineEdge }) {
  const v = useEdge(e.id)!;
  const { session } = useStudio();
  const { model } = session.getState();
  const inside = model.nodes.get(e.from)!.assembly;
  // the drawing does not always say what a line is made of
  const name = e.kind ? EDGE_NAMES[e.kind] : inside && inside === model.nodes.get(e.to)!.assembly ? EDGE_NAMES.bus : 'Connection';
  const bare = v.tone === 'unknown' && [e.from, e.to].some((id) => session.getState().solution.undrawn.includes(id));
  const port = e.port ? PORT_WORDS[e.port] : undefined;
  return (
    <div className="inspector inspector-edge">
      <section className="ins-state">
        <Head tag={nameOf(model, e.id)} />
        <Word tone={v.tone}>
          <strong>{groupWord(v)}</strong>
        </Word>
        {bare && <p className="ins-reason">No source is drawn for it.</p>}
        <p className="ins-what">{[name, e.conductors, e.lengthM && `${e.lengthM} m`].filter(Boolean).join(', ')}</p>
        <ReadingNote ids={[e.id]} />
      </section>
      <section className="ins-ends">
        <Ends title="From" ends={[{ id: e.from }]} none="" />
        <Ends title="To" ends={[{ id: e.to, port }]} none="" />
      </section>
      <section className="ins-read" aria-label="Readings">
        <dl className="rows">
          {v.tone === 'unknown' ? (
            <Row name="Current, power">not known</Row>
          ) : (
            <>
              {v.kwKnown ? (
                <>
                  <Row name="Current">{currentText(v)}</Row>
                  <Row name="Power">{kw(v.kw)}</Row>
                </>
              ) : (
                <Row name="Current, power">not known</Row>
              )}
              <Row name="Direction">{v.flow === 0 ? 'No flow' : `To ${tagOf(model, v.flow === 1 ? e.to : e.from)}`}</Row>
            </>
          )}
        </dl>
      </section>
      <ModelNote />
    </div>
  );
}

function AssemblyInspector({ a }: { a: AssemblyInfo }) {
  const { session } = useStudio();
  const views = useSession((s) => s.views);
  const g = useSession((s) => s.groups[a.id])!;
  const undrawn = useSession((s) => s.solution.undrawn);
  const { model } = session.getState();
  const d = describe(model, a.id)!;
  const inside = [...a.buses, ...a.devices];
  return (
    <div className="inspector inspector-asm">
      <section className="ins-state">
        <Head tag={d.tag} note={ratings(d.ratings)} />
        {inside.length > 0 && (
          <Word tone={g.tone}>
            <strong>{groupWord(g)}</strong>
          </Word>
        )}
        <p className="ins-what">
          {a.name !== a.tag ? a.name : ASSEMBLY_NAMES[a.kind]}, {a.devices.length === 1 ? '1 device' : `${a.devices.length} devices`}
        </p>
        {lineupReason(model, a, views, g, undrawn).map((x) => (
          <p key={x} className="ins-reason">
            {x}
          </p>
        ))}
        {a.inferred && <p className="ins-reason">The one-line does not name this lineup, so it was made from its bus.</p>}
        <Reported lockCount={g.lockCount} label={g.feedLabel} />
        <Shown id={a.id} />
        {a.arcFlash && (
          <p className="ins-reason">
            Arc flash, from the study "{a.arcFlash.study}":{' '}
            <span className="num">
              {[a.arcFlash.boundaryM && `boundary ${a.arcFlash.boundaryM} m`, a.arcFlash.incidentCal && `${a.arcFlash.incidentCal} cal/cm2`].filter(Boolean).join(', ') ||
                'no values given'}
            </span>
          </p>
        )}
        <Alerts ids={[a.id, ...inside]} />
      </section>
      <section className="ins-devices" aria-label="Devices">
        <ul className="devices">
          {inside.map((id) => {
            const v = views[id]!;
            return (
              <li key={id}>
                <ItemLink id={id} />
                <span>{v.position ? positionText(v) : TYPE_NAMES[v.type]}</span>
                <span className="num">{v.tone === 'unknown' || !v.loadKnown ? '' : amps(v.amps)}</span>
              </li>
            );
          })}
        </ul>
      </section>
      <ModelNote />
    </div>
  );
}

export function Inspector({ id }: { id: string }) {
  const model = useSession((s) => s.model);
  const node = model.nodes.get(id);
  if (node) return <NodeInspector key={id} info={node} />;
  const e = model.edges.get(id);
  if (e) return <EdgeInspector key={id} e={e} />;
  const a = model.assemblies.get(id);
  return a ? <AssemblyInspector key={id} a={a} /> : null;
}
