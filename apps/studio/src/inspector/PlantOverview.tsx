import { useEffect, useRef, useState } from 'react';
import { GEN_RUNNING, kw } from '@openline3d/core';
import { useSession } from '@openline3d/session';
import { runNow, useScenarios } from '../dock/Scenarios';
import { useStudio } from '../app/studio';
import { GEN_WORDS, UPS_WORDS } from '../plant/words';
import { Button } from '../ui/Button';
import { Waiting } from './Battery';
import { ItemLink } from './Links';
import { loadOf } from './load';
import { ModelNote } from './Inspector';

/** The words of the document about itself: whole lines, and the rest on request. */
function Description({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const p = ref.current!;
    const look = () => setCut(p.scrollHeight > p.clientHeight + 2);
    const watch = new ResizeObserver(look);
    watch.observe(p);
    return () => watch.disconnect();
  }, []);
  return (
    <div>
      <p ref={ref} className="quiet plant-text" data-all={all || undefined}>
        {text}
      </p>
      {(cut || all) && (
        <Button kind="link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Less' : 'Read all'}
        </Button>
      )}
    </div>
  );
}

/** Shown while nothing is selected: the sources, the load, and something to try. */
export function PlantOverview() {
  const studio = useStudio();
  useSession((s) => s.tick);
  const { model, plant, views, doc } = studio.session.getState();
  const nodes = [...model.nodes.values()].map((n) => n.node);
  const sources = nodes.filter((n) => n.type === 'utility' || n.type === 'generator' || n.type === 'ups');
  const { loads, banks, open, asked, served, hazy } = loadOf(model, plant.state.loads, views);
  const word = (id: string, type: string) => {
    if (!plant.positionKnown(id)) return 'Unknown';
    if (type === 'utility') return plant.state.utilities[id] ? 'On' : 'Off';
    // the row is short, and "On" goes without saying
    if (type === 'ups') return UPS_WORDS[plant.state.ups[id]!.mode].replace(/^On (.)/, (_, c: string) => c.toUpperCase());
    const g = plant.state.generators[id]!;
    if (GEN_RUNNING.includes(g.state) || g.state !== 'auto_standby') return GEN_WORDS[g.state];
    return g.mode !== 'auto' ? 'Not in automatic' : plant.wayOut(id).none ? 'Cannot take load' : 'Standby';
  };
  const scenarios = useScenarios();
  const undrawn = studio.session.getState().solution.undrawn;
  const lists = [
    ['The one-line gives no power for', open],
    ['No power at', loads.filter((n) => views[n.id]!.tone === 'dead')],
    ['No source is drawn for', loads.filter((n) => undrawn.includes(n.id))],
    ['Nobody knows whether there is power at', loads.filter((n) => views[n.id]!.tone === 'unknown' && !undrawn.includes(n.id))],
  ] as const;
  return (
    <div className="inspector inspector-plant">
      <section className="ins-state">
        <h2>One plant, two views</h2>
        <p>Select an item in the drawing or the room, and the other one goes to it.</p>
        {doc.description && <Description key={doc.id} text={doc.description} />}
      </section>
      <section className="ins-read">
        <div className="ins-total">
          <h3>Sources</h3>
          {loads.length > 0 && (
            <span>
              Load served <span className="num">{hazy && served === 0 ? 'not known' : `${hazy ? 'at least ' : ''}${kw(served)}${asked !== null ? ` of ${kw(asked)}` : ''}`}</span>
            </span>
          )}
        </div>
        <ul className="devices">
          {sources.slice(0, 8).map((n) => (
            <li key={n.id}>
              <ItemLink id={n.id} />
              <span>{word(n.id, n.type)}</span>
              {views[n.id]!.kwKnown ? (
                <span className="num">{kw(views[n.id]!.kw)}</span>
              ) : (
                <span className="num" title="Nobody knows the load on it">
                  ? kW
                </span>
              )}
            </li>
          ))}
        </ul>
        <Waiting />
        {banks.length > 0 && <p className="quiet">Not in the load: {banks.map((n) => `${kw(views[n.id]!.kw)} into load bank ${views[n.id]!.tag}`).join(', ')}</p>}
        {sources.length > 8 && <p className="quiet">and {sources.length - 8} more sources. Find them by their tag.</p>}
        {lists.map(
          ([text, of]) =>
            of.length > 0 && (
              <p key={text} className="ins-dark">
                {text}{' '}
                {of.slice(0, 3).map((n) => (
                  <ItemLink key={n.id} id={n.id} />
                ))}
                {of.length > 3 && ` and ${of.length - 3} more`}
              </p>
            ),
        )}
      </section>
      {scenarios.length > 0 && (
        <section className="ins-try">
          <h3>Try a scenario</h3>
          <ul>
            {scenarios.map((x) => (
              <li key={x.id}>
                <Button kind="line" title={x.watch} onClick={() => runNow(studio, x)}>
                  {x.title}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ModelNote />
    </div>
  );
}
