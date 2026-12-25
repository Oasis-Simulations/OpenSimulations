/** Correct an imported one-line, or draw one. The scan lies behind the symbols at the same scale. */
import { useMemo, useRef, useState } from 'react';
import { buildModel, type OneLine } from '@openline3d/core';
import { drawnLayout, hasPositions } from '@openline3d/layout';
import * as edit from '../edit';
import { Desk } from './Desk';
import { frameOf, NONE, type Picked, type Underlay } from './frame';

export interface SheetEditorProps {
  doc: OneLine;
  onChange(doc: OneLine): void;
  /** the imported page, drawn behind the symbols, in the units of `pos` */
  underlay?: Underlay;
  className?: string;
  /** the lists of doubtful readings and of remarks; leave them out when the page shows its own */
  lists?: boolean;
}

export function SheetEditor({ doc, onChange, underlay, className = '', lists = true }: SheetEditorProps) {
  const work = useMemo(() => edit.placed(doc), [doc]);
  const getFrame = () =>
    frameOf(
      work,
      doc.nodes.some((n) => n.pos),
      underlay,
    );
  const [frame, setFrame] = useState(getFrame);
  const [past, setPast] = useState<OneLine[]>([]);
  const [future, setFuture] = useState<OneLine[]>([]);
  const [picked, setPicked] = useState<Picked>(NONE);
  /** `sent`: a change of ours is on its way to the page and back */
  const [seen, setSeen] = useState({ doc, url: underlay?.url, sent: false });
  /** the last move by an arrow key, and the step of the history that it began */
  const nudge = useRef<{ ids: string; at: number; step: OneLine } | null>(null);

  if (seen.doc !== doc || seen.url !== underlay?.url) {
    const other = seen.url !== underlay?.url || doc.id !== seen.doc.id || !doc.nodes.some((n) => seen.doc.nodes.some((m) => m.id === n.id));
    if (other) {
      setFrame(getFrame());
      setPast([]);
      setPicked(NONE);
      setFuture([]);
    } else if (!seen.sent) {
      // somebody else changed the document. Our own change is in the history already, also when the page added to it
      setPast([...past, seen.doc]);
      setFuture([]);
    }
    setSeen({ doc, url: underlay?.url, sent: false });
  }
  const emit = (next: OneLine) => {
    setSeen((s) => ({ ...s, sent: next !== doc }));
    onChange(next);
  };
  const commit = (next: OneLine, nudged?: ReadonlySet<string>) => {
    if (next === work) return;
    const [ids, at, last] = [[...(nudged ?? [])].join('\n'), performance.now(), nudge.current];
    // a run of presses that move the same items is one undo step
    const merge = !!nudged && !!last && last.ids === ids && last.step === past.at(-1) && at - last.at < 900;
    nudge.current = nudged ? { ids, at, step: merge ? last.step : work } : null;
    if (!merge) setPast((p) => [...p.slice(-199), work]);
    setFuture([]);
    emit(next);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setFuture([work, ...future]);
    emit(last);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setFuture(future.slice(1));
    setPast([...past, work]);
    emit(next);
  };

  const drawn = useMemo(() => {
    try {
      const model = buildModel(work);
      if (!hasPositions(model)) return null;
      return { model, layout: drawnLayout(model, { exact: true, scale: frame.k }) };
    } catch {
      return null;
    }
  }, [work, frame.k]);
  // what was removed by an undo or from outside is no longer selected
  const sel = useMemo<Picked>(() => {
    const ids = new Set(work.nodes.filter((n) => picked.ids.has(n.id)).map((n) => n.id));
    return { ids, edge: work.edges.some((e) => e.id === picked.edge) ? picked.edge : null };
  }, [work, picked]);

  if (!drawn)
    return (
      <div className={`ols ols-editor ols-empty ${className}`} role="alert">
        <p>This one-line cannot be drawn. Open another file, or go back one step.</p>
        <button type="button" className="ols-btn" disabled={!past.length} onClick={undo}>
          Undo
        </button>
      </div>
    );
  return (
    <Desk
      {...drawn}
      doc={work}
      frame={frame}
      underlay={underlay}
      className={className}
      lists={lists}
      sel={sel}
      onPick={setPicked}
      commit={commit}
      undo={past.length ? undo : null}
      redo={future.length ? redo : null}
    />
  );
}
