import { useSession } from '@openline3d/session';
import { useStudio } from '../app/studio';
import { Button } from '../ui/Button';
import { batteryOf, maybeOnBattery, minutesText, onBattery } from './battery-time';
import { ItemLink } from './Links';
import { waitText } from './settle';

/** How long each UPS that runs on its battery can go on, for the places where people look when the power is lost. */
export function OnBattery() {
  const { session } = useStudio();
  useSession((s) => s.tick);
  const { plant, views } = session.getState();
  const ids = onBattery(plant);
  const maybe = maybeOnBattery(plant);
  if (!ids.length && !maybe.length) return <Waiting />;
  return (
    <>
      <ul className="on-battery" aria-label="On battery">
        {ids.map((id) => (
          <li key={id}>
            <ItemLink id={id} />
            <span>
              on battery, <b>{minutesText(batteryOf(session.getState(), id).minutes)}</b>
              {views[id]!.kwKnown && ` at ${Math.round(views[id]!.kw)} kW`}
              {plant.batteryAssumed(id) && batteryOf(session.getState(), id).minutes !== null && (
                <small> The one-line does not describe this battery, so the model assumes a typical one.</small>
              )}
            </span>
          </li>
        ))}
        {maybe.map((id) => (
          <li key={id}>
            <ItemLink id={id} />
            <span>nobody knows whether it runs on its battery now</span>
          </li>
        ))}
      </ul>
      <Waiting />
    </>
  );
}

/** The feed began or a reading came back, and what the devices did before still has to show. A person may end that at once. */
export function Waiting() {
  const { session } = useStudio();
  useSession((s) => s.tick);
  const text = waitText(session.getState());
  if (!text) return null;
  return (
    <p className="watch">
      {text.join(' ')}{' '}
      <Button
        kind="link"
        title="From now on every device stands where the model has it. That is your decision, and it stands in the events."
        onClick={() => session.getState().takeAsIs()}
      >
        Take the present readings as they are
      </Button>
    </p>
  );
}
