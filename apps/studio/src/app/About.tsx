/** What this page is, whose it is, and what it does not do. Loaded when somebody asks. */
import licence from '../../../../LICENSE?raw';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { LICENCE_LINE, NAME, SENTENCE, SOURCE_URL, VERSION } from './product';

export function AboutDialog({ close, onSafety }: { close(): void; onSafety(): void }) {
  const owner = /Copyright.*/.exec(licence)?.[0];
  return (
    <Dialog title={NAME} onClose={close}>
      <p>{SENTENCE} The drawing and the room show the same live model of the plant.</p>
      <p>
        <b>{LICENCE_LINE}</b> Distributed under the MIT licence.{' '}
        <a href={SOURCE_URL} target="_blank" rel="noreferrer">
          Source on GitHub (access required)
        </a>
      </p>
      <div>
        <h3>What the simulation shows</h3>
        <ul className="bullets">
          <li>Follow power paths, compare loads and rehearse switching scenarios in a model.</li>
          <li>The room uses the diagram to estimate equipment locations. A building model can add site geometry.</li>
          <li>Commands affect the simulation only. The app cannot measure voltage or establish the condition of real equipment.</li>
        </ul>
        <Button kind="link" onClick={onSafety}>
          What live, de-energized and unknown mean here
        </Button>
      </div>
      <dl className="facts">
        <dt>Your files</dt>
        <dd>They are read in this browser and not uploaded. The one exception is a picture of a drawing that you choose to send to a reader.</dd>
        <dt>Version</dt>
        <dd className="num">{VERSION}</dd>
        <dt>Made by</dt>
        <dd>{owner?.replace(/^Copyright \(c\) \d+ /, '') ?? NAME}</dd>
        <dt>Parts</dt>
        <dd>
          {import.meta.env.PROD ? (
            <a href={`${import.meta.env.BASE_URL}third-party-notices.txt`} target="_blank" rel="noreferrer">
              Licences of the parts used here
            </a>
          ) : (
            'The build of this page carries the licences of all parts in one file.'
          )}
        </dd>
      </dl>
      <details>
        <summary>Text of the licence</summary>
        <pre className="code">{licence.trim()}</pre>
      </details>
    </Dialog>
  );
}
