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
  const [frame, setFrame] = useState(() =>
    frameOf(
      work,
      doc.nodes.some((n) => n.pos),
      underlay,
    ),
  );
  const [past, setPast] = useState<OneLine[]>([]);
  const [future, setFuture] = useState<OneLine[]>([]);
  const [picked, setPicked] = useState<Picked>(NONE);
  const [seen, setSeen] = useState({ doc, own: doc, url: underlay?.url });
  const nudge = useRef(0);

  if (seen.doc !== doc || seen.url !== underlay?.url) {
    // our own change came back, or somebody else changed the document
    if (doc !== seen.own || seen.url !== underlay?.url) {
      const other = seen.url !== underlay?.url || doc.id !== seen.doc.id || !doc.nodes.some((n) => seen.doc.nodes.some((m) => m.id === n.id));
      if (other) {
        setFrame(
          frameOf(
            work,
            doc.nodes.some((n) => n.pos),
            underlay,
          ),
        );
        setPast([]);
        setPicked(NONE);
      } else setPast([...past, seen.doc]);
      setFuture([]);
    }
    setSeen({ doc, own: doc, url: underlay?.url });
  }
  const emit = (next: OneLine) => {
    setSeen((s) => ({ ...s, own: next }));
    onChange(next);
  };
  const commit = (next: OneLine, merge = false) => {
    if (next === work) return;
    if (!merge) setPast((p) => [...p.slice(-199), work]);
    setFuture([]);
    emit(next);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    nudge.current = 0;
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
      nudge={nudge}
      undo={past.length ? undo : null}
      redo={future.length ? redo : null}
    />
  );
}
