import { useEffect, useState } from 'react';
import { useSession } from '@openline3d/session';
import { select, showTab } from '../app/actions';
import { useFeed, useStudio, useUi } from '../app/studio';
import { batteryOf, minutesText, onBattery } from '../inspector/battery-time';
import { clockText, tagOf } from '../plant/words';
import { Choice, IconButton } from '../ui/Button';
import { AlertMark } from '../ui/Marks';
import { ModelNote } from '../inspector/Inspector';
import { feedLine } from './FeedPanel';
import { remarkText, useTally } from './tally';
import { resetPlant } from './Scenarios';
import { PACED } from '../plant/words';

const clockOf = (t: number) => clockText(Math.floor(t)).replace(/\.0$/, '');

/** A settled plant publishes nothing, but its clock still runs: read it, do not wait to be told. */
function Time() {
  const { session } = useStudio();
  const now = () => clockOf(session.getState().plant.state.t);
  const [text, setText] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setText(clockOf(session.getState().plant.state.t)), 100);
    return () => clearInterval(id);
  }, [session]);
  return (
    <span className="num clock-time" title="Time in the model">
      {text}
    </span>
  );
}

export function Clock() {
  const studio = useStudio();
  const running = useSession((s) => s.running);
  const speed = useSession((s) => s.speed);
  const paced = useSession((s) => s.paced);
  const s = studio.session.getState();
  return (
    <div className="clock" role="group" aria-label="Clock of the model">
      <Time />
      {paced && (
        <span className="clock-why" title={PACED}>
          Real time, <span className="wide-only">set by the </span>live feed
        </span>
      )}
      <IconButton
        icon={running ? 'pause' : 'play'}
        name={paced ? PACED : running ? 'Pause the model (P)' : 'Run the model (P)'}
        disabled={paced}
        onClick={() => s.setRunning(!running)}
      />
      <Choice
        label="Speed"
        value={String(speed)}
        disabled={paced}
        options={[
          { value: '1', text: '1x', title: paced ? PACED : 'Real time' },
          { value: '5', text: '5x', title: paced ? PACED : undefined },
          { value: '20', text: '20x', title: paced ? PACED : undefined },
        ]}
        onChange={(v) => s.setSpeed(Number(v))}
      />
      <IconButton icon="reset" name="Back to normal: every device and source as drawn" onClick={() => resetPlant(studio)} />
    </div>
  );
}

/** While a UPS runs on its battery, the time left is what everybody asks for. It leads to the unit. */
function BatteryTime() {
  const studio = useStudio();
  useSession((s) => s.tick);
  const s = studio.session.getState();
  const { model } = s;
  const rows = onBattery(s.plant).map((id) => ({ id, m: batteryOf(s, id).minutes }));
  if (!rows.length) return null;
  const first = rows.reduce((a, b) => ((b.m ?? Infinity) < (a.m ?? Infinity) ? b : a));
  return (
    <button type="button" className="status-battery" title={`Show ${tagOf(model, first.id)}`} onClick={() => (select(studio, first.id), showTab(studio, 'item'))}>
      <span className="wide-only">{tagOf(model, first.id)} on battery</span>
      <span className="narrow-only">Battery</span> <span className="num">{minutesText(first.m).replace(/^about | left$/g, '')}</span>
    </button>
  );
}

export function StatusBar() {
  const studio = useStudio();
  const { critical, warning, remarks } = useTally();
  const feed = useFeed((s) => s);
  const saved = useUi((s) => s.saved);
  const busy = useUi((s) => s.busy);
  const line = feedLine(feed);
  return (
    <footer className="status">
      <button type="button" className="status-problems" title="Show the problems" onClick={() => showTab(studio, 'problems')}>
        {critical > 0 && (
          <span>
            <AlertMark level="critical" /> {critical}
            <span className="word"> critical</span>
          </span>
        )}
        {warning > 0 && (
          <span>
            <AlertMark level="warning" /> {warning}
            <span className="word"> {warning === 1 ? 'warning' : 'warnings'}</span>
          </span>
        )}
        {critical + warning === 0 && <span>No problems</span>}
        {remarks > 0 && <span className="status-remarks">{remarkText(remarks)}</span>}
      </button>
      <BatteryTime />
      {line && (
        <button type="button" className="status-feed" data-level={line.level} onClick={() => showTab(studio, 'feed')}>
          Live feed: {line.text}
        </button>
      )}
      {!busy && saved === 'saved' && (
        <button type="button" className="status-saved" title="What this browser keeps, and how to remove it" onClick={() => studio.ui.setState({ dialog: 'storage' })}>
          Kept in this browser only
        </button>
      )}
      <span className="status-text" role="status">
        {busy ?? (saved === 'failed' || saved === 'full' ? 'Not kept in this browser. Download it to keep it.' : '')}
      </span>
      {!busy && <ModelNote />}
      <Clock />
    </footer>
  );
}
