import { TONES, type Tone } from '@openline3d/session';
import { BACKFED } from '../plant/words';
import { Dialog } from '../ui/Dialog';
import { ToneMark } from '../ui/Marks';

const STATES: readonly { tone: Tone; word: string; means: string; not: string }[] = [
  {
    tone: 'live',
    word: TONES.live.word,
    means: 'A path of closed devices leads from a source that is on to this point.',
    not: 'That somebody measured the real point.',
  },
  { tone: 'dead', word: TONES.dead.word, means: 'No source of the model reaches this point.', not: 'That there is no voltage at the real point.' },
  { tone: 'split', word: TONES.split.word, means: 'An open device with voltage on one side.', not: 'That the other side has none.' },
  { tone: 'backfeed', word: BACKFED, means: 'Power comes from behind. An open breaker can be live at its load side.', not: 'That the opened breaker took the voltage away.' },
  {
    tone: 'unknown',
    word: TONES.unknown.word,
    means: 'The live feed does not say, a device has not settled yet, or no source is drawn for it.',
    not: 'That a supply is absent.',
  },
];

export function SafetyText() {
  return (
    <div className="prose">
      <p>
        Explore power paths, estimate loads and rehearse device changes in a simulation. <b>The model cannot measure voltage or determine whether real work can proceed.</b>
      </p>
      <h3>The states</h3>
      <table>
        <thead>
          <tr>
            <th>Shown</th>
            <th>Means, in the model</th>
            <th>Does not mean</th>
          </tr>
        </thead>
        <tbody>
          {STATES.map((s) => (
            <tr key={s.tone}>
              <td>
                <ToneMark tone={s.tone} size={13} /> <b>{s.word}</b>
              </td>
              <td>{s.means}</td>
              <td>{s.not}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>The drawing uses red for live and green for de-energized in the model. Words and symbols distinguish the states alongside the colours.</p>
      <h3>What the model cannot know</h3>
      <ul>
        <li>That the drawing is old, or that a line of it was read wrong.</li>
        <li>That a breaker shows open and has a welded contact.</li>
        <li>A temporary cable, a portable generator, a second source that nobody drew.</li>
        <li>Control power, space heaters and instrument circuits from another panel.</li>
        <li>Charge in capacitors, in batteries or in a long cable, and voltage induced by the cable beside it.</li>
        <li>
          How long a battery lasts when the one-line does not give its time and the rating of the UPS in kW. The model takes a typical one. The real one may be empty earlier, and
          then a load that is shown live is dead. It may also last longer, so after that time the load is unknown. A load without a power that is larger than its UPS may empty its
          battery earlier too.
        </li>
      </ul>
      <h3>When something is not known</h3>
      <p>
        An item is shown as de-energized only when it is de-energized in every case that fits what the live feed has said, and as live only when it is live in every such case.
        Everything else is unknown.
      </p>
      <p>
        A missing reading reaches further than one item. While nobody knew a breaker, a transfer switch may have moved, a generator may have started and a battery may have run
        empty. The same holds for the time before a feed began. So the devices stay unknown until what they go by has been the same for long enough. That takes about a minute and a
        half with one transfer switch between the utility and the load, and about 25 seconds more for each further one behind it. The panel of the plant says how long it is now.
      </p>
      <p>Some things take hours, and some never settle by themselves:</p>
      <ul>
        <li>
          What hangs on a UPS without an input, once its battery may be empty, is unknown until a full battery would be empty. No time settles it for a battery that the one-line
          does not describe.
        </li>
        <li>
          A transfer switch in manual, the breaker of a generator that is drawn closed, a static switch between two good sources and some tie schemes need a reading or a command.
        </li>
        <li>
          What hangs on a supply that the live feed calls de-energized while the model finds it live is unknown until the two agree. The supply itself is shown live, with a
          warning.
        </li>
        <li>A load without a power in the one-line: nobody knows how long a battery or a tank behind it lasts, nor the power of what feeds it.</li>
      </ul>
      <p>
        The button <b>Take the present readings as they are</b> ends the wait at once. From then on every device stands where the model has it. The page cannot tell whether that is
        so. You decide it, and it stands in the list of events.
      </p>
      <h3>When the live feed and the model disagree</h3>
      <ul>
        <li>The feed says dead and the model finds a source: the item is shown live, with a warning that says who says what.</li>
        <li>The feed says energized and the model finds no source: the item is live, and so is what it feeds.</li>
        <li>In both cases, what the model only took for granted on the way there is unknown until a reading says otherwise.</li>
      </ul>
      <h3>Using the simulation</h3>
      <ul>
        <li>Commands change the model only. A connected feed can report real readings and lock counts.</li>
        <li>Use the simulation for exploration and training. It cannot authorize work or determine isolation points.</li>
        <li>Arc flash values, when provided, come from a named study in the document. The simulation does not calculate them.</li>
        <li>A missing reading remains blank or appears as a dash.</li>
      </ul>
      <p>A procedure follows steps supplied in the document. “Matches the model” compares a step with the simulated state only.</p>
    </div>
  );
}

export function SafetyDialog({ close }: { close(): void }) {
  return (
    <Dialog title="What this page says about live and dead" onClose={close} wide>
      <SafetyText />
    </Dialog>
  );
}
