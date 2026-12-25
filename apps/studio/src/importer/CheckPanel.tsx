/** One step after the other, with the original beside the reading: nothing covers the page here. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildModel, parseOneLine, toldApart, type Issue, type OneLine } from '@openline3d/core';
import type { ImportResult } from '@openline3d/import';
import { confirmReadings } from '../doc/remarks';
import { Button } from '../ui/Button';
import { AlertMark } from '../ui/Marks';
import { certainty, itemsOf, nameOf, readAs, steps, windowOf, type Box, type Reading, type Step } from './checklist';
import { feedFromElsewhere, turn } from './correct';
import './check.css';

export type Shown = Reading;
type Page = { url: string; w: number; h: number };

/** As many as a person takes in at once. */
const SHEET = 12;
const boxesOf = (doc: OneLine, r: Reading): Box[] => itemsOf(doc, r.kind, r.id).flatMap((n) => (n.source?.box ? [n.source.box] : []));
const titleOf = (doc: OneLine, r: Reading) => itemsOf(doc, r.kind, r.id).map(nameOf).join(' to ');

function Cut({ page, view, boxes, label }: { page: Page; view: Box; boxes: readonly Box[]; label: string }) {
  const m = 0.012 * view[2];
  return (
    <svg viewBox={view.join(' ')} role="img" aria-label={label}>
      <image href={page.url} width={page.w} height={page.h} preserveAspectRatio="none" />
      {boxes.map((b, i) => (
        <rect key={i} x={b[0] - m} y={b[1] - m} width={b[2] + 2 * m} height={b[3] + 2 * m} strokeWidth={0.004 * view[2]} />
      ))}
    </svg>
  );
}

/** Look-alikes side by side: the one that is different stands out, and it can be taken out. */
function Tiles({
  doc,
  page,
  items,
  isOn,
  onToggle,
  word,
  onShow,
}: {
  doc: OneLine;
  page: Page | undefined;
  items: readonly Reading[];
  isOn(id: string): boolean;
  onToggle(id: string): void;
  /** what a mark says */
  word: string;
  onShow(r: Reading): void;
}) {
  return (
    <ul className="check-tiles">
      {items.map((r) => {
        const boxes = boxesOf(doc, r);
        const view = page && windowOf(boxes, page, 1, 0.03);
        const name = titleOf(doc, r);
        return (
          <li key={r.id} data-off={(!isOn(r.id) && word === 'right') || undefined}>
            <button type="button" onClick={() => onShow(r)} title="Show it in the drawing">
              {page && view && <Cut page={page} view={view} boxes={boxes} label={`The page around ${name}`} />}
              <b>{name}</b>
              {r.kind === 'node' && <span>{itemsOf(doc, 'node', r.id).map(readAs)}</span>}
            </button>
            <label>
              <input type="checkbox" checked={isOn(r.id)} onChange={() => onToggle(r.id)} /> <span className="hidden-text">{name}: </span>
              {word}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

const ORDER = { error: 0, warning: 1, info: 2 };
/** What the program says about the document as it stands, whoever read or drew it. */
export function remarksOf(doc: OneLine): Issue[] {
  const r = parseOneLine(doc);
  const all = r.ok ? [...r.issues, ...buildModel(r.doc).issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]) : r.issues;
  return toldApart(doc, all);
}

function Remarks({ doc, onShow }: { doc: OneLine; onShow(r: Reading): void }) {
  const list = useMemo(() => remarksOf(doc), [doc]);
  const wrong = list.filter((i) => i.severity === 'error').length;
  const at = (i: Issue): Reading | null => {
    const node = i.ids.find((id) => doc.nodes.some((n) => n.id === id)) ?? doc.nodes.find((n) => n.in && i.ids.includes(n.in))?.id;
    if (node) return { kind: 'node', id: node };
    const edge = i.ids.find((id) => doc.edges.some((e) => e.id === id));
    return edge ? { kind: 'edge', id: edge } : null;
  };
  if (!list.length) return null;
  return (
    // an error stays in sight, because nothing can be built before it is gone
    <details className="check-remarks" key={wrong ? 'wrong' : 'rest'} open={wrong > 0}>
      <summary>
        {list.length} {list.length === 1 ? 'remark' : 'remarks'}
        {wrong > 0 && `, ${wrong} to correct first`}
      </summary>
      <ul>
        {list.map((i, n) => {
          const to = at(i);
          const row = (
            <>
              <AlertMark level={i.severity === 'error' ? 'critical' : i.severity === 'warning' ? 'warning' : 'info'} /> <span>{i.text}</span>
            </>
          );
          return (
            <li key={n}>
              {to ? (
                <button type="button" onClick={() => onShow(to)}>
                  {row}
                </button>
              ) : (
                <p>{row}</p>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function CheckPanel({
  doc,
  read,
  original,
  said,
  shown,
  onShow,
  onClose,
  onChange,
  onLeave,
}: {
  doc: OneLine;
  read: ImportResult;
  /** what a person compares it with: the page, the drawing or the schedule */
  original: string;
  /** what else changed with the last correction */
  said: string;
  shown: Shown | null;
  onShow(s: Shown): void;
  /** back to the whole list */
  onClose(): void;
  /** `turned`: connections that were turned with the answer */
  onChange(doc: OneLine, said?: string, turned?: readonly string[]): void;
  /** builds the room with the rest not checked. Missing while the document has errors */
  onLeave?: () => void;
}) {
  const page = read.underlay;
  /** taken out of a group by hand: these are asked one by one */
  const [aside, setAside] = useState<ReadonlySet<string>>(new Set());
  /** the marks that a person changed on the sheet that is shown */
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [wide, setWide] = useState(1);
  const list = useMemo(() => steps(doc, read.issues, aside), [doc, read, aside]);
  const sum = certainty(doc, list);

  const at = shown ? list.findIndex((s) => s.items.some((x) => x.kind === shown.kind && x.id === shown.id)) : -1;
  const step = list[at];
  const many = !!step && step.items.length > 1;
  // a group comes in sheets, and the sheet with the item that was clicked is the one to show
  const place = many ? step.items.findIndex((x) => x.id === shown!.id) : 0;
  const from = SHEET * Math.floor(place / SHEET);
  const sheet = !step ? [] : step.kind === 'lines' || !many ? step.items : step.items.slice(from, from + SHEET);
  // a source that is not there would show dead equipment as live, so nobody gets one without a mark by hand
  const byHand = many && step.kind === 'unfed';
  const isOn = (id: string) => off.has(id) === byHand;
  const ticked = sheet.filter((x) => isOn(x.id)).map((x) => x.id);

  const items = shown && !(many && step.kind !== 'lines') ? itemsOf(doc, shown.kind, shown.id) : [];
  const boxes = many && step.kind === 'lines' ? sheet.flatMap((x) => boxesOf(doc, x)) : shown ? boxesOf(doc, shown) : [];
  const view = page && items.length > 0 ? windowOf(boxes, page, wide) : null;

  // the list is long, and the step that was chosen in it opens above it
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [step?.key, from]);

  const go = (i: number, of: readonly Step[] = list) => {
    const next = of[(i + of.length) % of.length]?.items[0];
    if (next) onShow(next);
  };
  /** Stores an answer and goes on. What was not ticked comes back on its own. */
  const answer = (next: OneLine, text?: string, turned?: readonly string[]) => {
    const out = new Set([...aside, ...(byHand ? [] : sheet.filter((x) => !isOn(x.id)).map((x) => x.id))]);
    setAside(out);
    setOff(new Set());
    onChange(next, text, turned);
    const then = steps(next, read.issues, out);
    const same = then.findIndex((s) => s.key === step?.key && s.items.length > 0);
    // the answered step is gone, so the next one stands in its place
    if (then.length) go(same >= 0 ? same : Math.min(Math.max(at, 0), then.length - 1), then);
  };
  const toggle = (id: string) => {
    const next = new Set(off);
    if (!next.delete(id)) next.add(id);
    setOff(next);
  };
  const share = Math.round((100 * (sum.all - sum.open)) / Math.max(1, sum.all));

  return (
    <section className="import-check" ref={panel} aria-label="Check the reading" data-step={step ? '' : undefined}>
      <div className="check-head">
        <h3>{sum.steps ? `${sum.steps} ${sum.steps === 1 ? 'step' : 'steps'} to check` : 'No open questions'}</h3>
        {/* on a phone one question has the page to itself, and this leads back */}
        <Button kind="link" onClick={onClose}>
          All steps
        </Button>
      </div>
      <div className="check-sum">
        <div className="check-bar" aria-hidden="true">
          <i style={{ width: `${share}%` }} />
        </div>
        <p>
          {sum.all - sum.open} of {sum.all} items and connections are clear, and {sum.open} {sum.open === 1 ? 'is' : 'are'} open.
          {sum.first > 0 && ` ${sum.first === 1 ? 'The first step matters' : `The first ${sum.first} steps matter`} most: sources, transfer switches and the main path.`}
          {sum.steps > 0 && !sum.first && ' What matters most is checked.'}
        </p>
        {sum.open > 0 && onLeave && (
          <Button kind="line" onClick={onLeave} title="Builds the room. What you did not check stays marked in the drawing, in the room and in the list of problems">
            Leave the rest as not checked
          </Button>
        )}
      </div>
      {!list.length && <p>The reader has no more questions. It can still be wrong or have missed something, so compare the whole {original}.</p>}
      {said && (
        <p className="check-first" role="status">
          {said}
        </p>
      )}

      {many && <h4>{step.title}</h4>}
      {page && view && (
        <figure className="check-page">
          <Cut page={page} view={view} boxes={boxes} label={`The ${original} around ${items.map(nameOf).join(' and ')}`} />
          <figcaption>
            <span>The {original} as it was drawn</span>
            <Button kind="link" disabled={wide <= 0.5} onClick={() => setWide(wide / 2)}>
              Closer
            </Button>
            <Button kind="link" disabled={wide >= 8} onClick={() => setWide(wide * 2)}>
              Wider
            </Button>
          </figcaption>
        </figure>
      )}
      {shown && page && !view && items.length > 0 && <p>This item is not on the {original}. Somebody added it here.</p>}
      {items.length > 0 && !many && (
        <dl className="check-read">
          {items.map((n) => (
            <div key={n.id}>
              <dt>{nameOf(n)}</dt>
              <dd>{readAs(n)}</dd>
            </div>
          ))}
        </dl>
      )}
      {step && <p aria-live="polite">{step.why}</p>}
      {many && step.kind === 'lines' && (
        <ul className="check-lines">
          {sheet.map((r) => (
            <li key={r.id}>
              <label>
                <input type="checkbox" checked={isOn(r.id)} onChange={() => toggle(r.id)} /> {titleOf(doc, r)}
              </label>
            </li>
          ))}
        </ul>
      )}
      {many && step.kind !== 'lines' && (
        <>
          <p className="quiet">
            {step.items.length > SHEET ? `${from + 1} to ${from + sheet.length} of ${step.items.length}. ` : ''}
            {byHand ? 'Mark each one whose power comes from another sheet.' : 'Compare them, and take the mark off each one that is wrong or different. It comes back on its own.'}
          </p>
          <Tiles doc={doc} page={page} items={sheet} isOn={isOn} onToggle={toggle} word={byHand ? 'other sheet' : 'right'} onShow={onShow} />
        </>
      )}
      {step?.kind === 'unfed' && (
        <p className="quiet">
          {page ? 'Was a line missed?' : `Is its feeder not named in the ${original}?`} Click the item in the drawing and connect it to what feeds it, with a line from one of its
          dots or under Connections. Does the power come from another sheet? Then a source is added that stands for it. Until then nobody knows whether{' '}
          {many ? 'these have' : 'it has'} power.
        </p>
      )}
      {list.length > 0 && (
        <div className="line check-go">
          <Button kind="line" onClick={() => go(at < 0 ? -1 : at - 1)}>
            Previous
          </Button>
          <Button kind="line" onClick={() => go(at + 1)}>
            {at < 0 ? 'Start' : 'Next'}
          </Button>
          {step?.kind === 'fed' ? (
            <Button
              kind="solid"
              onClick={() => {
                const r = turn(doc, step.items[0]!.id, read);
                answer(r.doc, r.said, r.turned);
              }}
            >
              Turn the connection
            </Button>
          ) : step?.kind === 'unfed' ? (
            <Button kind="solid" disabled={!ticked.length} onClick={() => answer(ticked.reduce((d, id) => feedFromElsewhere(d, id, read), doc))}>
              {many ? `${ticked.length || 'None'} from another sheet` : 'It is fed from another sheet'}
            </Button>
          ) : (
            <Button kind="solid" disabled={!ticked.length && !sheet.length} onClick={() => answer(confirmReadings(doc, new Set(ticked)))}>
              {!many ? 'This is right' : ticked.length ? `These ${ticked.length} are right` : 'None is right'}
            </Button>
          )}
        </div>
      )}
      <ol className="check-list">
        {list.map((s, i) => (
          <li key={s.key} data-first={s.first || undefined}>
            <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => go(i)}>
              <b>{s.title}</b>
              <span>{s.why}</span>
            </button>
          </li>
        ))}
      </ol>
      <Remarks doc={doc} onShow={onShow} />
    </section>
  );
}
