import type { ReactNode } from 'react';
import { SheetView } from '@openline3d/sheet';
import { useSession } from '@openline3d/session';
import { useStudio, useUi } from '../app/studio';
import type { Pane } from '../app/ui';
import { Button, Choice, IconButton } from '../ui/Button';
import { Guard } from '../ui/Guard';
import { Splitter } from '../ui/Splitter';
import { useAspect } from '../ui/useMedia';
import { RoomBody, RoomTools, WalkHint } from './RoomPane';
import { SwapNote } from './SwapNote';

function PaneFrame({
  pane,
  title,
  hidden,
  tools,
  children,
  full,
  onFull,
}: {
  pane: Pane;
  title: ReactNode;
  hidden: boolean;
  tools?: ReactNode;
  children: ReactNode;
  full: boolean;
  onFull?: () => void;
}) {
  return (
    // a hidden pane keeps its size and its camera, so it is right when it comes back
    <section className={`pane pane-${pane}`} data-hidden={hidden || undefined} inert={hidden} aria-label={pane === 'drawing' ? 'One-line drawing' : '3D room'}>
      <header className="pane-head">
        <h2>{title}</h2>
        {tools}
        {onFull && (
          <IconButton
            icon={full ? 'split' : 'full'}
            name={full ? 'Show both panes (2)' : pane === 'drawing' ? 'Drawing only (1)' : 'Room only (3)'}
            aria-pressed={full}
            onClick={onFull}
          />
        )}
      </header>
      <div className="pane-body">{children}</div>
    </section>
  );
}

function SheetTitle() {
  const doc = useSession((s) => s.doc);
  const d = doc.drawing;
  return (
    <>
      One-line
      {d?.number && (
        <small className="num">
          {' '}
          {d.number}
          {d.revision && ` rev ${d.revision}`}
        </small>
      )}
    </>
  );
}

export function NarrowSwitch() {
  const { ui } = useStudio();
  const pane = useUi((s) => s.narrow);
  return (
    <div className="narrow-switch">
      <Choice
        label="Pane"
        value={pane}
        options={[
          { value: 'drawing', text: 'Drawing' },
          { value: 'room', text: 'Room' },
        ]}
        onChange={(narrow) => ui.setState({ narrow })}
      />
      <OtherPane />
    </div>
  );
}

/** On a phone only one pane is in view: say where the selected item can be seen too. */
function OtherPane() {
  const { ui } = useStudio();
  const pane = useUi((s) => s.narrow);
  const tag = useSession((s) => (s.selected ? (s.views[s.selected]?.tag ?? s.model.assemblies.get(s.selected)?.tag) : null));
  if (!tag) return null;
  return (
    <Button kind="link" onClick={() => ui.setState({ narrow: pane === 'drawing' ? 'room' : 'drawing' })}>
      {pane === 'drawing' ? `See ${tag} in the room` : `See ${tag} on the drawing`}
    </Button>
  );
}

/** The room gets the larger share, and more of it the wider the window is. A drawing is read by zooming; a room is not. */
const standardSplit = (aspect: number) => Math.round(Math.min(44, Math.max(32, 60 - 14 * aspect)));

export function Panes({ narrow, only, roomTools = true }: { narrow: boolean; only?: Pane; roomTools?: boolean }) {
  const { ui } = useStudio();
  const model = useSession((s) => s.model);
  const aspect = useAspect();
  const split = useUi((s) => s.split) ?? standardSplit(aspect);
  const full = useUi((s) => s.full);
  const shown = useUi((s) => s.narrow);
  const single: Pane | null = only ?? (narrow ? shown : full);
  const toggle = (p: Pane) => () => ui.setState({ full: full === p ? null : p });
  const canFull = !narrow && !only;
  return (
    <div className="panes" data-single={single ?? undefined} style={{ '--split': `${split}%` } as React.CSSProperties}>
      {only !== 'room' && (
        <PaneFrame pane="drawing" title={<SheetTitle />} hidden={single === 'room'} full={full === 'drawing'} onFull={canFull ? toggle('drawing') : undefined}>
          <Guard what="The drawing" reset={model}>
            <SheetView className="sheet-view" operate />
          </Guard>
        </PaneFrame>
      )}
      {!single && <Splitter label="Width of the drawing" axis="x" value={split} min={20} max={75} onChange={(v) => ui.setState({ split: v })} />}
      {only !== 'drawing' && (
        <PaneFrame
          pane="room"
          title="Room"
          hidden={single === 'drawing'}
          tools={roomTools && <RoomTools compact={narrow} />}
          full={full === 'room'}
          onFull={canFull ? toggle('room') : undefined}
        >
          <RoomBody />
          <PickHint />
          <WalkHint />
          <SwapNote />
        </PaneFrame>
      )}
    </div>
  );
}

/** While an element of the building model is being chosen for a tag. */
function PickHint() {
  const { ui, session } = useStudio();
  const id = useUi((s) => s.building?.picking ?? null);
  if (!id) return null;
  const { model } = session.getState();
  const tag = model.nodes.get(id)?.tag ?? model.assemblies.get(id)?.tag ?? id;
  return (
    <div className="pick-hint" role="status">
      Click the element that is {tag}.
      <Button kind="link" onClick={() => ui.setState((s) => ({ building: s.building && { ...s.building, picking: null } }))}>
        Stop
      </Button>
    </div>
  );
}
