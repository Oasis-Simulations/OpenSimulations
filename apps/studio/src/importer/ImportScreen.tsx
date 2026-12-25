import { useEffect, useMemo, useRef, useState } from 'react';
import { parseOneLine, toldApart } from '@openline3d/core';
import { SheetEditor } from '@openline3d/sheet';
import { editDocument } from '../app/actions';
import { useStudio, useUi } from '../app/studio';
import { uncheckedOf } from '../doc/remarks';
import type { ImportJob } from '../app/ui';
import { Progress } from '../building/BuildingPanel';
import { Button, Choice } from '../ui/Button';
import { AlertMark } from '../ui/Marks';
import { CheckPanel, type Shown as Current } from './CheckPanel';
import { follow as follows } from './correct';
import { acceptDraft, cancelImport, setDraft, startImport } from './flow';
import { showInEditor, shownAt } from './show';

/** In memory for as long as the page is open, and nowhere else. */
let apiKey = '';
let model = '';

function KeyForm({ job }: { job: ImportJob }) {
  const studio = useStudio();
  const [key, setKey] = useState(apiKey);
  const [modelId, setModelId] = useState(model);
  return (
    <form
      className="import-step"
      onSubmit={(e) => {
        e.preventDefault();
        apiKey = key.trim();
        model = modelId.trim();
        if (apiKey) void startImport(studio, { apiKey, model, page: job.requestedPage });
      }}
    >
      <h2>Read {job.file?.name} with the Anthropic API</h2>
      {job.text ? <p role="alert">{job.text}</p> : <p>A picture has no text or lines to read, so a model has to look at it.</p>}
      <p>The picture goes from this browser straight to api.anthropic.com, and the cost goes to your own account. It goes nowhere else.</p>
      <label className="field">
        Your Anthropic API key
        <input type="password" value={key} autoFocus required autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value)} />
      </label>
      <label className="field">
        Model ID, if you want another model
        <input value={modelId} autoComplete="off" spellCheck={false} onChange={(e) => setModelId(e.target.value)} />
      </label>
      <p className="quiet">Leave it empty to use the usual one. Another model has to accept images.</p>
      <p className="quiet">The key stays in the memory of this page. It is not stored, and it is gone when you close or reload the page.</p>
      <p className="quiet">If you have the drawing as a PDF or DXF from CAD, open that instead. It is read here, without a key, and with fewer mistakes.</p>
      <div className="line">
        <Button type="submit" kind="solid" disabled={!key.trim()}>
          Send the picture and read it
        </Button>
        <Button kind="line" onClick={() => editDocument(studio, true)}>
          Draw it by hand
        </Button>
        <Button kind="line" onClick={() => cancelImport(studio)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The code of the reader for a page that looks like something else. */
const WRONG_SHEET = 'no-one-line';

/** What a file is called here: only a PDF has pages, and a schedule was never drawn. */
const originalOf = (job: ImportJob) => (/\.csv$/i.test(job.file?.name ?? '') ? 'schedule' : /\.dxf$/i.test(job.file?.name ?? '') ? 'drawing' : 'page');

/** Asked once, before the list of things to check: on a floor plan nothing in that list makes sense. */
function WrongSheet({ job, text, onGo }: { job: ImportJob; text: string; onGo(): void }) {
  const studio = useStudio();
  const page = job.result?.underlay;
  const what = originalOf(job);
  const n = job.result?.doc.nodes.length ?? 0;
  return (
    <div className="import">
      <div className="import-step">
        <h2>This may be no one-line</h2>
        <p role="alert">{text.replace(/\bThis page\b|\bthis page\b/g, (m) => m.replace('page', what))}</p>
        <p>
          The reader took {n === 1 ? 'one shape' : `${n} shapes`} on it for equipment. A room built from {n === 1 ? 'it' : 'them'} would be wrong. If this is the one-line after
          all, go on and compare every item.
        </p>
        {page && <img className="wrong-sheet" src={page.url} alt={`The ${what} that was read`} />}
        <PageChoice job={job} />
        <div className="line">
          <Button kind="solid" onClick={() => studio.ui.setState({ importing: null, dialog: 'open' })}>
            Choose another file
          </Button>
          <Button kind="line" onClick={onGo}>
            Go on with this {what}
          </Button>
          <Button kind="line" onClick={() => editDocument(studio, true)}>
            Draw it by hand
          </Button>
          <Button kind="line" onClick={() => cancelImport(studio)}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

/** What the reader says about its own work. The editor lists what is wrong with the document itself. */
function ReaderNotes({ job }: { job: ImportJob }) {
  const notes = job.result?.notes ?? [];
  // doubtful readings are in the list beside the drawing, where each one leads to its place
  const issues = useMemo(() => (job.result ? toldApart(job.result.doc, job.result.issues).filter((i) => i.severity !== 'info' && i.code !== WRONG_SHEET) : []), [job.result]);
  const [open, setOpen] = useState(false);
  if (!notes.length && !issues.length) return null;
  return (
    <div className="reader-notes">
      <Button kind="link" icon={open ? 'down' : 'right'} aria-expanded={open} onClick={() => setOpen(!open)}>
        What the reader did{issues.length > 0 && `, ${issues.length} ${issues.length === 1 ? 'warning' : 'warnings'}`}
      </Button>
      {open && (
        <ul>
          {issues.map((i, n) => (
            <li key={`i${n}`}>
              <AlertMark level={i.severity === 'error' ? 'critical' : 'warning'} /> {i.text}
            </li>
          ))}
          {notes.map((n, i) => (
            <li key={`n${i}`}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A drawing set has many pages, and the reader may have picked the wrong one. */
function PageChoice({ job }: { job: ImportJob }) {
  const studio = useStudio();
  const [n, setN] = useState(String(job.page));
  if (!job.file || !/\.pdf$/i.test(job.file.name) || job.pages === 1) return null;
  const titles = new Map(job.result?.others?.map((o) => [o.page, o.title]));
  const read = (page: number) => void startImport(studio, { page });
  if (job.pages)
    return (
      <label className="small-field">
        Page
        <select value={job.page} onChange={(e) => read(Number(e.target.value))}>
          {Array.from({ length: job.pages }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1} of {job.pages}
              {titles.get(i + 1) && `, ${titles.get(i + 1)}`}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <form
      className="small-field"
      onSubmit={(e) => {
        e.preventDefault();
        if (Number(n) >= 1) read(Math.floor(Number(n)));
      }}
    >
      <label className="small-field">
        Page
        <input type="number" min={1} max={999} value={n} onChange={(e) => setN(e.target.value)} />
      </label>
      <Button type="submit" kind="line" disabled={Number(n) === job.page || !(Number(n) >= 1)}>
        Read this page
      </Button>
    </form>
  );
}

type Shown = 'both' | 'page' | 'read';

function Review({ job }: { job: ImportJob }) {
  const studio = useStudio();
  const draft = job.draft!;
  const ok = useMemo(() => parseOneLine(draft).ok, [draft]);
  const imported = job.purpose === 'import';
  const paged = !!job.result?.underlay;
  const original = originalOf(job);
  // labels stand where the page has its own words, so the page comes first and the reading beside it
  const [shown, setShown] = useState<Shown>(imported ? 'page' : 'both');
  const [current, setCurrent] = useState<Current | null>(null);
  /** what followed from the last correction, until the next one */
  const [said, setSaid] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const follow = (e: { target: EventTarget }) => {
    const at = shownAt(e.target);
    if (at) setCurrent(at);
  };
  const open = uncheckedOf(draft).length;
  /** a change by hand can say more than it changed: a symbol that is a source after all feeds, and is not fed */
  const change = (d: typeof draft) => {
    if (!imported || !job.result) return setDraft(studio, d);
    const next = follows(draft, d, job.result);
    setSaid(next.said);
    setDraft(studio, next.doc, next.turned);
  };
  // its keys (undo, delete, select all) work from the first moment
  useEffect(() => document.querySelector<SVGSVGElement>('.review-sheet .ols-svg')?.focus({ preventScroll: true }), []);
  return (
    <div className="review" data-shown={paged ? shown : undefined} data-checking={(imported && !!current) || undefined}>
      <header className="review-head">
        <div>
          <h2>{imported ? `Check ${job.file?.name}` : job.purpose === 'new' ? 'New one-line' : `Edit ${draft.name}`}</h2>
          <p>
            {imported
              ? `The reader makes mistakes. Compare each item with the ${original} and correct what is wrong.`
              : 'Add, move, connect and name the items. The room is built from what you draw.'}
          </p>
        </div>
        <PageChoice job={job} />
        {paged && (
          <Choice
            label="Text on the drawing"
            value={shown}
            options={[
              { value: 'page', text: 'Page', title: 'The page as it was drawn. Click an item to see how it was read' },
              { value: 'both', text: 'Both', title: 'What was read, on a plate over the page' },
              { value: 'read', text: 'Readings', title: 'Only what was read' },
            ]}
            onChange={setShown}
          />
        )}
        <label className="review-name push">
          Name
          <input value={draft.name} maxLength={160} onChange={(e) => e.target.value && setDraft(studio, { ...draft, name: e.target.value })} />
        </label>
        <div className="line">
          {open > 0 && <span className="review-open">{open} not checked</span>}
          <Button kind="line" onClick={() => cancelImport(studio)}>
            {imported ? 'Cancel' : 'Leave without changes'}
          </Button>
          <Button
            kind="solid"
            disabled={!ok}
            title={!ok ? 'Correct the errors in the list first' : open ? 'What you did not check stays marked in the drawing and in the list of problems' : undefined}
            onClick={() => acceptDraft(studio)}
          >
            {job.purpose === 'edit' ? 'Update the room' : 'Build the room'}
          </Button>
        </div>
      </header>
      <ReaderNotes job={job} />
      <div className="check-body" ref={body} onClick={follow} onFocus={follow}>
        {imported && job.result && (
          <CheckPanel
            doc={draft}
            read={job.result}
            original={original}
            said={said}
            shown={current}
            onShow={(s) => {
              if (body.current) showInEditor(body.current, draft, s);
              setCurrent(s);
            }}
            onClose={() => setCurrent(null)}
            onChange={(d, text = '', turned) => {
              setSaid(text);
              setDraft(studio, d, turned);
            }}
            onLeave={ok ? () => acceptDraft(studio) : undefined}
          />
        )}
        <SheetEditor className="review-sheet" doc={draft} onChange={change} underlay={job.result?.underlay} lists={!imported} />
      </div>
    </div>
  );
}

export function ImportScreen() {
  const studio = useStudio();
  const job = useUi((s) => s.importing);
  /** the reading that a person wants to check although the page looks like something else */
  const [wanted, setWanted] = useState<ImportJob['result']>(null);
  if (!job) return null;
  const wrong = job.purpose === 'import' && job.result !== wanted ? job.result?.issues.find((i) => i.code === WRONG_SHEET) : undefined;
  if (job.phase === 'review' && wrong) return <WrongSheet job={job} text={wrong.text} onGo={() => setWanted(job.result)} />;
  if (job.phase === 'review' && job.draft) return <Review job={job} />;
  return (
    <div className="import">
      {job.phase === 'key' && <KeyForm job={job} />}
      {job.phase === 'reading' && (
        <div className="import-step">
          <h2>Reading {job.file?.name}</h2>
          <Progress value={job.progress} text={job.text} />
          <Button kind="line" onClick={() => cancelImport(studio)}>
            Cancel
          </Button>
        </div>
      )}
      {job.phase === 'error' && (
        <div className="import-step">
          <h2>{job.file?.name} could not be read</h2>
          <p role="alert">{job.text}</p>
          <p className="quiet">A PDF or DXF that was written by a CAD program works best.</p>
          <PageChoice job={job} />
          <div className="line">
            <Button kind="solid" onClick={() => studio.ui.setState({ importing: null, dialog: 'open' })}>
              Choose another file
            </Button>
            <Button kind="line" onClick={() => editDocument(studio, true)}>
              Draw it by hand
            </Button>
            <Button kind="line" onClick={() => cancelImport(studio)}>
              Back to the room
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
