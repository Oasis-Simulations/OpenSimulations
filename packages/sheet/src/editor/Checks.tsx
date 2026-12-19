/** The two lists beside the drawing: readings to check, and remarks on the document. */
import { useState, type ReactNode } from 'react';
import type { Issue, Model, OneLine } from '@openline3d/core';
import * as edit from '../edit';
import type { Picked } from './frame';

/** One reading after the other: look at the page, then confirm or correct. */
export function Doubts({
  doc,
  list,
  sel,
  tagOf,
  onGo,
  onChange,
}: {
  doc: OneLine;
  list: edit.Doubt[];
  sel: Picked;
  tagOf(id: string): string;
  onGo(ids: string[], edge?: string | null): void;
  onChange(doc: OneLine): void;
}) {
  // "all checked" is only true of readings that somebody was asked about
  const [asked, setAsked] = useState(list.length > 0);
  if (list.length && !asked) setAsked(true);
  const imported = doc.nodes.some((n) => n.source) || doc.edges.some((e) => e.confidence !== undefined);
  if (!imported) return null;
  const at = list.findIndex((d) => (d.kind === 'node' ? sel.ids.has(d.id) : sel.edge === d.id));
  const go = (i: number) => {
    const d = list[(i + list.length) % list.length];
    if (d) onGo(d.kind === 'node' ? [d.id] : [], d.kind === 'edge' ? d.id : null);
  };
  const d = list[at];
  const name = (x: edit.Doubt) => {
    if (x.kind === 'node') return tagOf(x.id);
    const e = doc.edges.find((y) => y.id === x.id)!;
    return `${tagOf(e.from)} to ${tagOf(e.to)}`;
  };
  return (
    <section className="ols-section" aria-label="Readings to check">
      <h3>{list.length ? `${list.length} ${list.length === 1 ? 'reading' : 'readings'} to check` : asked ? 'All readings checked' : 'No uncertain readings'}</h3>
      {!list.length && !asked && <p>The reader marked nothing as uncertain. Compare it with the page all the same.</p>}
      {list.length > 0 && (
        <>
          <p aria-live="polite">
            {d ? (
              <>
                {at + 1} of {list.length}: <b>{name(d)}</b>, {Math.round(d.confidence * 100)} percent sure. Compare it with the page.
              </>
            ) : (
              'The reader was not sure of these. Compare each with the page.'
            )}
          </p>
          <div className="ols-row">
            <button type="button" className="ols-btn" onClick={() => go(at < 0 ? -1 : at - 1)}>
              Previous
            </button>
            <button type="button" className="ols-btn" onClick={() => go(at + 1)}>
              Next
            </button>
            <button
              type="button"
              className="ols-btn ols-main"
              disabled={!d}
              onClick={() => {
                if (!d) return;
                onChange(edit.settle(doc, d));
                const next = list[at + 1] ?? list[0];
                if (next && next !== d) onGo(next.kind === 'node' ? [next.id] : [], next.kind === 'edge' ? next.id : null);
              }}
            >
              This is right
            </button>
          </div>
          <details>
            <summary>All of them</summary>
            <ul className="ols-list">
              {list.map((x, i) => (
                <li key={x.kind + x.id}>
                  <button type="button" aria-current={i === at || undefined} onClick={() => go(i)}>
                    <Mark kind="ask" /> <span>{name(x)}</span> <i>{Math.round(x.confidence * 100)}%</i>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

export function Remarks({ issues, model, onGo }: { issues: Issue[]; model: Model; onGo(ids: string[], edge?: string | null): void }) {
  const errors = issues.filter((i) => i.severity === 'error').length;
  return (
    <section className="ols-section" aria-label="Remarks">
      <h3>{issues.length ? `${issues.length} ${issues.length === 1 ? 'remark' : 'remarks'}${errors ? `, ${errors} to correct first` : ''}` : 'No remarks'}</h3>
      <ul className="ols-list">
        {issues.map((x, i) => {
          const nodes = x.ids.flatMap((id) =>
            model.nodes.has(id) ? [id] : model.assemblies.has(id) ? [...model.nodes.values()].filter((n) => n.assembly === id).map((n) => n.node.id) : [],
          );
          const edge = nodes.length ? null : (x.ids.find((id) => model.edges.has(id)) ?? null);
          const row: ReactNode = (
            <>
              <Mark kind={x.severity} /> <span>{x.text}</span>
            </>
          );
          return (
            <li key={i}>
              {nodes.length || edge ? (
                <button type="button" onClick={() => onGo(nodes, edge)}>
                  {row}
                </button>
              ) : (
                <p>{row}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
const MARKS = {
  error: ['Error', 'M8 1.5L14.5 8L8 14.5L1.5 8ZM8 4.5V9M8 11v.2'],
  warning: ['Warning', 'M8 2L14.5 13.5H1.5ZM8 6.5V10M8 11.8v.1'],
  info: ['Note', 'M8 1.5a6.5 6.5 0 1 0 .01 0ZM8 7.2V11.5M8 4.8v.1'],
  ask: ['To check', 'M8 1.5a6.5 6.5 0 1 0 .01 0ZM6 6.3a2 2 0 1 1 2.6 2c-.4 .2 -.6 .5 -.6 1.1M8 11.5v.1'],
} as const;
const Mark = ({ kind }: { kind: keyof typeof MARKS }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" className={`ols-m ols-m-${kind}`} role="img" aria-label={MARKS[kind][0]}>
    <path d={MARKS[kind][1]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
