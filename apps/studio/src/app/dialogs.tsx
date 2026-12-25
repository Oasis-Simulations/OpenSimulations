import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { TONES, useSession, type Tone } from '@openline3d/session';
import { BUILDING_TYPES, download, fileBase, ONE_LINE_TYPES } from '../doc/files';
import { ownLabels } from '../doc/labels';
import { SAMPLE_MODELS, SAMPLES } from '../doc/samples';
import { dateText, readOwn, ROOM, sizeText, type OwnEntry } from '../doc/storage';
import { CONFIG_FILE } from '../embed/host-config';
import { CONTROLS, embedUrl, iframeCode, type EmbedControl, type Panes } from '../embed/params';
import { parseOrigins } from '../embed/protocol';
import { tagOf } from '../plant/words';
import { ToneMark } from '../ui/Marks';
import { Button, Choice } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Progress } from '../building/BuildingPanel';
import { downloadJson, editDocument, forgetDocument, notice, openDocument, openOwn, renameOwn, select, takeFiles, takeSampleFile } from './actions';
import { PANE_KEYS, SHORTCUTS } from './shortcuts';
import { equipmentChoices, OPEN_UNITS, type PackUnit } from './ui';
import { useStudio, useUi, type Studio } from './studio';

const AboutDialog = lazy(() => import('./About').then((m) => ({ default: m.AboutDialog })));
const FormatDialog = lazy(() => import('./Format').then((m) => ({ default: m.FormatDialog })));
const SafetyDialog = lazy(() => import('./Safety').then((m) => ({ default: m.SafetyDialog })));

/** One small drawing in each type, for a visitor who has none at hand. */
const TRY_FILES = ['pdf', 'dxf', 'csv'].map((ext) => ({ text: ext.toUpperCase(), name: `commercial-service.${ext}` }));

/** A place to drop a file, and a button for the same. */
function FilePicker({ accept, text }: { accept: readonly string[]; text: string }) {
  const studio = useStudio();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="file-picker">
      <Button kind="solid" icon="open" onClick={() => input.current!.click()} autoFocus>
        Choose a file
      </Button>
      <p>{text}</p>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept.join(',')}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          void takeFiles(studio, files);
        }}
      />
    </div>
  );
}

async function csvExample(s: Studio): Promise<void> {
  const { csvTemplate } = await import('@openline3d/import');
  download('one-line-example.csv', csvTemplate(), 'text/csv');
  notice(s, 'The example is in your downloads. Change it in a spreadsheet and open it here.');
}

function OpenDialog({ close }: { close(): void }) {
  const studio = useStudio();
  return (
    <Dialog title="Open a one-line" onClose={close}>
      <FilePicker accept={ONE_LINE_TYPES} text="or drop it anywhere on this page. PDF and DXF from CAD, CSV, JSON, or a picture." />
      <div className="line wrap">
        No drawing at hand? Read one of ours:
        <span className="line">
          {TRY_FILES.map((f) => (
            <Button key={f.name} kind="line" onClick={() => void takeSampleFile(studio, f.name)}>
              {f.text}
            </Button>
          ))}
        </span>
      </div>
      <dl className="facts">
        <dt>PDF, DXF, CSV</dt>
        <dd>
          Read in this browser. You check the result before the room is built. A CSV has one row for each item:{' '}
          <Button kind="link" onClick={() => void csvExample(studio)}>
            download an example
          </Button>
        </dd>
        <dt>JSON</dt>
        <dd>
          The format of this page. A person or a program can write it:{' '}
          <Button kind="link" onClick={() => studio.ui.setState({ dialog: 'format' })}>
            see an example and the fields
          </Button>
        </dd>
        <dt>Picture</dt>
        <dd>You can send a picture to the Anthropic API using your own key and model ID. The page asks before sending it.</dd>
        <dt>Your files</dt>
        <dd>Nothing is uploaded, except a picture that you choose to send. Your one-lines are kept in this browser until you remove them.</dd>
      </dl>
      <h3>Samples</h3>
      <ul className="plain-list">
        {SAMPLES.map((d) => (
          <li key={d.id}>
            <button type="button" className="sample" onClick={() => openDocument(studio, d)}>
              <b>{d.name}</b>
              <span>{d.description}</span>
            </button>
          </li>
        ))}
      </ul>
      <Button kind="link" onClick={() => editDocument(studio, true)}>
        Start with a new one-line
      </Button>
    </Dialog>
  );
}

function BuildingDialog({ close }: { close(): void }) {
  const studio = useStudio();
  const model = useSession((s) => (s.doc.origin?.kind === 'sample' ? SAMPLE_MODELS[s.doc.id] : undefined));
  return (
    <Dialog title="Load a building model" onClose={close}>
      <FilePicker accept={BUILDING_TYPES} text="or drop it anywhere on this page. IFC or GLB." />
      <p>The page looks for the equipment tags of this one-line on the elements of the model. You confirm the matches. Then the states show on the real model.</p>
      <dl className="facts">
        <dt>From Revit</dt>
        <dd>Export as IFC4 or IFC2x3 with the electrical equipment, and with the tags in Mark or Panel Name.</dd>
        <dt>Your files</dt>
        <dd>The model is read in this browser. It is not uploaded and not kept.</dd>
      </dl>
      {model && (
        <Button kind="line" icon="building" onClick={() => void takeSampleFile(studio, model)}>
          Use the sample model of this one-line
        </Button>
      )}
    </Dialog>
  );
}

function OwnRow({ e }: { e: OwnEntry }) {
  const studio = useStudio();
  const open = useUi((s) => s.key === e.key);
  const label = ownLabels(useUi((s) => s.own)).get(e.key);
  const [name, setName] = useState(e.name);
  const [asked, setAsked] = useState(false);
  useEffect(() => setName(e.name), [e.name]);
  const rename = () => (name.trim() ? renameOwn(studio, e.key, name) : setName(e.name));
  return (
    <li className="own">
      <label className="own-name">
        <span className="hidden-text">Name</span>
        <input
          value={name}
          maxLength={160}
          onChange={(x) => setName(x.target.value)}
          onBlur={rename}
          onKeyDown={(x) => {
            if (x.key === 'Enter') x.currentTarget.blur();
          }}
        />
      </label>
      <p className="quiet">
        {open && <b>Open now. </b>}
        {label !== e.name && <>Listed as "{label}". </>}
        {e.items} items, {sizeText(e.size)}, changed {dateText(e.savedAt)}
      </p>
      {asked ? (
        <div className="line wrap" role="group" aria-label={`Remove ${e.name}`}>
          <span>There is no copy anywhere else.</span>
          <Button kind="solid" icon="trash" onClick={() => forgetDocument(studio, e.key)}>
            Remove it for good
          </Button>
          <Button kind="line" autoFocus onClick={() => setAsked(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <div className="line wrap">
          <Button kind="line" disabled={open} onClick={() => openOwn(studio, e.key)}>
            Open
          </Button>
          <Button
            kind="line"
            onClick={() => {
              const doc = readOwn(e.key);
              if (doc) download(`${fileBase(doc.name)}.json`, JSON.stringify(doc, null, 2), 'application/json');
            }}
          >
            Download
          </Button>
          <Button kind="line" onClick={() => setAsked(true)}>
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}

function StorageDialog({ close }: { close(): void }) {
  const own = useUi((s) => s.own);
  const used = own.reduce((sum, e) => sum + e.size, 0);
  return (
    <Dialog title="Your one-lines in this browser" onClose={close}>
      {own.length ? (
        <ul className="own-list">
          {own.map((e) => (
            <OwnRow key={e.key} e={e} />
          ))}
        </ul>
      ) : (
        <p>Nothing is kept yet. A one-line that you open, draw or change is listed here. The samples are not, as long as you do not change them.</p>
      )}
      <p>
        They stay here until you remove them, or until you clear the data of this site in the browser. They are not sent to any server. People who use this browser profile can open
        them. {own.length > 0 && `${sizeText(used)} of ${sizeText(ROOM)} are in use.`}
      </p>
      <p>Building models, pictures of drawings and API keys are never stored.</p>
    </Dialog>
  );
}

const MORE = /^And (\d+) more\.$/;

/** Everything that is wrong with a file, so that a person repairs it in one go. */
function IssuesDialog({ close }: { close(): void }) {
  const { ui } = useStudio();
  const refused = useUi((s) => s.refusedFile);
  if (!refused) return null;
  const { name } = refused;
  // the core stops at a number of mistakes, and says in its last line how many more there are
  const issues = refused.issues.filter((i) => !MORE.test(i));
  const n = issues.length + Number(refused.issues.map((i) => MORE.exec(i)?.[1]).find(Boolean) ?? 0);
  return (
    <Dialog
      title={`${name} cannot be opened`}
      onClose={close}
      footer={
        <Button kind="solid" onClick={() => ui.setState({ dialog: 'open' })}>
          Open another file
        </Button>
      }
    >
      <p>{n === 1 ? 'One thing in it is wrong.' : `${n} things in it are wrong.`} What was open before is still open. The names in the list are the ids in the file.</p>
      <ol className="issue-list">
        {issues.map((i, n) => (
          <li key={n}>{i}</li>
        ))}
      </ol>
      {n > issues.length && <p>And {n - issues.length} more.</p>}
      <Button kind="link" onClick={() => ui.setState({ dialog: 'format' })}>
        See the fields of the JSON format
      </Button>
    </Dialog>
  );
}

/** What the layout assumed and what it could not meet. */
function RoomNotesDialog({ close }: { close(): void }) {
  const studio = useStudio();
  const notes = useUi((s) => s.roomNotes);
  const model = useSession((s) => s.model);
  const units = useUi((s) => s.packUnits);
  const packs = useUi((s) => s.packs);
  const equipment = useUi((s) => s.equipment);
  const links = (ids: readonly string[], max = 8) => (
    <span className="problem-items">
      {ids
        .filter((u) => model.nodes.has(u) || model.assemblies.has(u))
        .slice(0, max)
        .map((u) => (
          <button
            key={u}
            type="button"
            className="item-link"
            onClick={() => {
              close();
              select(studio, u);
            }}
          >
            <span className="tag">{tagOf(model, u)}</span>
          </button>
        ))}
      {ids.length > max && <span>and {ids.length - max} more</span>}
    </span>
  );
  /** units of the pack by product, and by whether the document asked for it */
  const products = Object.values(
    units.reduce<Record<string, PackUnit[]>>((by, u) => {
      (by[`${u.product} | ${u.asked ?? ''}`] ??= []).push(u);
      return by;
    }, {}),
  );
  const list = (severity: 'warning' | 'info') => {
    const mine = notes.filter((n) => n.severity === severity);
    return (
      mine.length > 0 && (
        <>
          <h3>{severity === 'warning' ? 'What it could not meet' : 'What it assumed'}</h3>
          <ul className="room-notes">
            {mine.map((n, i) => (
              <li key={i}>
                {n.text}
                {n.units.length > 0 && links(n.units)}
              </li>
            ))}
          </ul>
        </>
      )
    );
  };
  return (
    <Dialog title="How this room was made" onClose={close}>
      <p>
        A one-line says what is connected, not where it stands. The page places the units itself: by voltage and by side, with working space in front of them. The rules that it
        follows are in the list below. It is a sketch to walk through, not a design of the building.
      </p>
      {packs.length > 0 && (
        <>
          <h3>Equipment</h3>
          {products.length > 0 ? (
            <ul className="room-notes">
              {products.map((of) => (
                <li key={of[0]!.key}>
                  <b>{of[0]!.product}</b>, from {equipmentChoices(packs).find((c) => c.value === equipment)?.text}.{' '}
                  {of[0]!.asked ? `The one-line names it: "${of[0]!.asked}".` : 'Chosen by rating. The one-line names no product.'}
                  {links(
                    of.map((u) => u.key),
                    12,
                  )}
                </li>
              ))}
              <li>Every other unit is a generic model of this project.</li>
            </ul>
          ) : (
            <p>Every unit is a generic model of this project. {equipment !== OPEN_UNITS && 'No product of the pack has the ratings of a unit in this one-line.'}</p>
          )}
        </>
      )}
      {list('warning')}
      {list('info')}
      {notes.length === 0 && <p>Every rule of the layout was met, and nothing had to be assumed.</p>}
    </Dialog>
  );
}

function KeyList({ keys, wide }: { keys: typeof SHORTCUTS; wide?: boolean }) {
  return (
    <dl className={wide ? 'keys keys-wide' : 'keys'}>
      {keys.map((k) => (
        <div key={k.keys}>
          <dt>
            <kbd>{k.keys}</kbd>
          </dt>
          <dd>{k.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** In the words of Safety.tsx. */
const LEGEND: readonly { tone: Tone; text: string }[] = [
  { tone: 'live', text: 'A source that is on reaches it in the model.' },
  { tone: 'dead', text: 'No source in the model reaches it. That is not a statement that it may be touched.' },
  { tone: 'split', text: 'An open device with voltage on one side.' },
  { tone: 'backfeed', text: 'Live from its load side: power comes from behind, also when a breaker before it is open.' },
  { tone: 'unknown', text: 'Nobody knows: no source is drawn for it, or the live feed does not say. Treat it as live.' },
];

function KeysDialog({ close }: { close(): void }) {
  const { ui } = useStudio();
  const packs = useUi((s) => s.packs.length > 0);
  return (
    <Dialog title="Help and shortcuts" onClose={close}>
      <p>
        The drawing and the room show the same plant. Click an item in one and the other goes to it. Its state, readings and controls are in the panel below. To open or close a
        breaker, select it and use the button beside it on the drawing, its handle in the room, or the button in the panel.
      </p>
      <h3>The marks</h3>
      <dl className="legend">
        {LEGEND.map((x) => (
          <div key={x.tone}>
            <dt>
              <ToneMark tone={x.tone} size={13} /> {TONES[x.tone].word}
            </dt>
            <dd>{x.text}</dd>
          </div>
        ))}
      </dl>
      <h3>Keys</h3>
      <KeyList keys={packs ? SHORTCUTS : SHORTCUTS.filter((k) => k.keys !== 'U')} />
      <h3>While a pane has the focus</h3>
      <KeyList keys={PANE_KEYS} wide />
      <p>Orbit: drag to turn, right drag to move, wheel to come closer. Walk: drag to look.</p>
      <p>
        The colours follow the power industry: red is live, green is de-energized. That is the opposite of a traffic light.{' '}
        <Button kind="link" onClick={() => ui.setState({ dialog: 'safety' })}>
          What the page says about live and dead
        </Button>
      </p>
    </Dialog>
  );
}

const CONTROL_TEXT: Record<EmbedControl, string> = { item: 'Selected item', room: 'Room tools', clock: 'Clock', procedure: 'Procedures' };

const MESSAGES = `const frame = document.querySelector('iframe').contentWindow;
frame.postMessage({ openline3d: 1, type: 'select', id: 'YOUR-ID' }, 'STUDIO');
addEventListener('message', (e) => {
  if (e.origin === 'STUDIO' && e.data.openline3d === 1) console.log(e.data);
});`;

/** The messages in short, so that nobody has to look for a file. */
function MessagesHelp() {
  const session = useStudio().session;
  const id = [...session.getState().model.nodes.keys()][0]!;
  return (
    <details>
      <summary>Messages between your page and the frame</summary>
      <dl className="facts">
        <dt>Your page sends</dt>
        <dd>
          <code>load</code> with <code>doc</code>, <code>select</code> with <code>id</code>, <code>feed</code> with <code>states</code>, <code>startProcedure</code> with{' '}
          <code>id</code>
        </dd>
        <dt>The frame sends</dt>
        <dd>
          <code>ready</code>, <code>selected</code>, <code>stateChanged</code>, and <code>error</code> with the reason
        </dd>
      </dl>
      <pre className="code" tabIndex={0} aria-label="Example of the messages">
        {MESSAGES.replaceAll('STUDIO', location.origin).replace('YOUR-ID', id)}
      </pre>
      <p>Wait for the message "ready" before you send anything.</p>
    </details>
  );
}

function EmbedDialog({ close }: { close(): void }) {
  const studio = useStudio();
  const doc = useSession((s) => s.doc);
  const sample = SAMPLES.find((d) => d === doc);
  const [src, setSrc] = useState(sample ? '' : 'https://example.com/one-line.json');
  const [panes, setPanes] = useState<Panes>('both');
  const [controls, setControls] = useState<EmbedControl[]>(['item', 'room']);
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState(false);
  const url = useMemo(() => embedUrl({ base: location.href, sample: sample?.id ?? SAMPLES[0]!.id, src, panes, controls, origin }), [sample, src, panes, controls, origin]);
  const code = iframeCode(url);
  const page = parseOrigins([origin])[0];
  /** a page that the host has to list before it gets messages */
  const other = page && page !== location.origin ? page : null;
  const wrongPage = origin !== '' && parseOrigins([origin]).length === 0;
  useEffect(() => setCopied(false), [code]);
  return (
    <Dialog title="Embed in another page" onClose={close} wide>
      <div className="embed-form">
        <div className="field">
          <label htmlFor="embed-src">Address of the one-line on your server (JSON)</label>
          <input id="embed-src" type="url" value={src} placeholder={sample ? `Empty: the sample "${sample.name}"` : ''} onChange={(e) => setSrc(e.target.value.trim())} />
          <small>
            Your server has to let this page read the file. It does that with one header: <code>Access-Control-Allow-Origin: {location.origin}</code>
          </small>
        </div>
        <div className="field">
          <label htmlFor="embed-origin">Address of the page that has the frame</label>
          <input id="embed-origin" type="url" value={origin} placeholder="https://your-site.com" aria-invalid={wrongPage} onChange={(e) => setOrigin(e.target.value.trim())} />
          <small role={wrongPage ? 'alert' : undefined}>
            {wrongPage ? 'This is not a web address. It starts with https://' : 'Needed only for messages between that page and the frame: then no other page gets them.'}
          </small>
        </div>
        <div className="field">
          <span>Panes</span>
          <Choice
            label="Panes"
            value={panes}
            options={[
              { value: 'both', text: 'Both' },
              { value: 'drawing', text: 'Drawing' },
              { value: 'room', text: 'Room' },
            ]}
            onChange={setPanes}
          />
        </div>
        <fieldset className="field">
          <legend>Shown with them</legend>
          {CONTROLS.map((c) => (
            <label key={c} className="small-field">
              <input type="checkbox" checked={controls.includes(c)} onChange={(e) => setControls(CONTROLS.filter((x) => (x === c ? e.target.checked : controls.includes(x))))} />
              {CONTROL_TEXT[c]}
            </label>
          ))}
        </fieldset>
      </div>
      <pre className="code" tabIndex={0} aria-label="Code to copy">
        {code}
      </pre>
      <div className="line">
        <Button
          kind="solid"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code);
              setCopied(true);
            } catch {
              setCopied(false);
              getSelection()?.selectAllChildren(document.querySelector('.code')!);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy the code'}
        </Button>
        <a href={url} target="_blank" rel="noreferrer">
          Open it alone
        </a>
        {!sample && (
          <Button kind="link" onClick={() => downloadJson(studio)}>
            Download this one-line as JSON
          </Button>
        )}
      </div>
      {!sample && <p>This page never uploads your one-line. Download it, put the file on your own server, and give its address above.</p>}
      {src && (
        <details open={other !== null}>
          <summary>Who may read your one-line</summary>
          <p>
            Any page can put this address into a frame. So messages about a one-line from an address go only to pages of {location.origin}, and to the pages that you list in the
            file <code>{CONFIG_FILE}</code> beside <code>index.html</code> of this studio:
          </p>
          <pre className="code" tabIndex={0} aria-label={`Example of ${CONFIG_FILE}`}>
            {`{ "embed": { "origins": ["${other ?? 'https://your-site.com'}"] } }`}
          </pre>
          <p>
            A person who can open the drawing still sees it in any frame. To stop that, let your server send the header{' '}
            <code>Content-Security-Policy: frame-ancestors 'self' {other ?? 'https://your-site.com'}</code>
          </p>
        </details>
      )}
      <MessagesHelp />
    </Dialog>
  );
}

function LabelsDialog({ close }: { close(): void }) {
  const studio = useStudio();
  const room = useUi((s) => s.room);
  const [size, setSize] = useState<'1280x720' | '1920x1080' | '640x640'>('1280x720');
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = async () => {
    const [width, height] = size.split('x').map(Number) as [number, number];
    const mine = (abort.current = new AbortController());
    setProgress(0);
    try {
      const r = await room!.exportLabels({ width, height, onProgress: setProgress, signal: mine.signal });
      if (mine.signal.aborted) return;
      download(`${fileBase(studio.session.getState().doc.name)}-pictures.zip`, r.file, 'application/zip');
      notice(studio, `${r.images} pictures with ${r.boxes} labelled boxes are in the zip file.`);
      close();
    } catch (e) {
      if (mine.signal.aborted) return;
      notice(studio, `The pictures could not be written. ${e instanceof Error ? e.message : ''}`.trim());
      close();
    }
  };
  return (
    <Dialog
      title="Labelled pictures"
      onClose={close}
      footer={
        progress === null ? (
          <Button kind="solid" onClick={run} disabled={!room}>
            Make the pictures
          </Button>
        ) : (
          <Button
            kind="line"
            onClick={() => {
              abort.current?.abort();
              close();
            }}
          >
            Stop
          </Button>
        )
      }
    >
      <p>
        Pictures of every unit at eye height, with a box and a name for each piece of equipment, in the COCO format. Use them to train or test a camera model that finds equipment.
      </p>
      <p>They are drawings of a model, not photographs. Mix them with real pictures of your site.</p>
      {progress === null ? (
        <div className="field">
          <span>Size of each picture</span>
          <Choice
            label="Size"
            value={size}
            options={[
              { value: '1280x720', text: '1280 x 720' },
              { value: '1920x1080', text: '1920 x 1080' },
              { value: '640x640', text: '640 x 640' },
            ]}
            onChange={setSize}
          />
        </div>
      ) : (
        <Progress value={progress} text="Taking the pictures" />
      )}
    </Dialog>
  );
}

export function Dialogs() {
  const { ui } = useStudio();
  const dialog = useUi((s) => s.dialog);
  const close = () => ui.setState({ dialog: null });
  switch (dialog) {
    case 'about':
    case 'safety':
    case 'format':
      return (
        <Suspense fallback={null}>
          {dialog === 'about' && <AboutDialog close={close} onSafety={() => ui.setState({ dialog: 'safety' })} />}
          {dialog === 'safety' && <SafetyDialog close={close} />}
          {dialog === 'format' && <FormatDialog close={close} />}
        </Suspense>
      );
    case 'issues':
      return <IssuesDialog close={close} />;
    case 'open':
      return <OpenDialog close={close} />;
    case 'building':
      return <BuildingDialog close={close} />;
    case 'storage':
      return <StorageDialog close={close} />;
    case 'room-notes':
      return <RoomNotesDialog close={close} />;
    case 'keys':
      return <KeysDialog close={close} />;
    case 'embed':
      return <EmbedDialog close={close} />;
    case 'labels':
      return <LabelsDialog close={close} />;
    default:
      return null;
  }
}
