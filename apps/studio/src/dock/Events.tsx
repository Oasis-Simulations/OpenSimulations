import { useSession } from '@openline3d/session';
import { useStudio, useUi } from '../app/studio';
import { OnBattery } from '../inspector/Battery';
import { ItemLink } from '../inspector/Links';
import { clockText } from '../plant/words';
import { Button } from '../ui/Button';
import { resetPlant } from './Scenarios';

const KIND = { action: 'Command', state: 'State', alarm: 'Alarm', clear: 'Clear', refused: 'Refused' } as const;

export function Events() {
  const studio = useStudio();
  const events = useSession((s) => s.events);
  const scenario = useUi((s) => s.scenario);
  return (
    <div className="panel">
      {scenario && (
        <p className="watch">
          <b>{scenario.title}.</b> {scenario.watch}{' '}
          <Button kind="link" onClick={() => resetPlant(studio)}>
            Back to normal
          </Button>
        </p>
      )}
      <OnBattery />
      {events.length === 0 ? (
        <p className="quiet">{studio.embed ? 'Nothing has happened yet. Open a breaker.' : 'Nothing has happened yet. Open a breaker, or start one of the scenarios.'}</p>
      ) : (
        <ol className="events" aria-label="Events, newest first">
          {[...events].reverse().map((e, i) => (
            <li key={events.length - i} data-kind={e.kind}>
              <time className="num">{clockText(e.t)}</time>
              {e.id ? <ItemLink id={e.id} /> : <span className="quiet">Whole plant</span>}
              <span>
                {e.kind === 'alarm' || e.kind === 'refused' ? <b>{KIND[e.kind]}. </b> : null}
                {e.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
