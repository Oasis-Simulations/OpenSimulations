import { lazy, Suspense, useEffect, useState } from 'react';
import { useSession } from '@openline3d/session';
import { useStudio, useUi } from '../app/studio';
import { setEquipment } from '../app/actions';
import { expose } from '../app/probes';
import { equipmentChoices } from '../app/ui';
import { Button, Choice } from '../ui/Button';
import { Guard } from '../ui/Guard';
import { Menu } from '../ui/Menu';
import { useMedia } from '../ui/useMedia';
import { setMode, WALK_KEYS } from './walk';
import { hasWebgl } from './webgl';

const RoomStage = lazy(() => import('./RoomStage'));
// it needs the equipment sizes, which come with the 3D code
const FloorPlan = lazy(() => import('./FloorPlan').then((m) => ({ default: m.FloorPlan })));
const LoadingText = lazy(() => import('./RoomStage').then((m) => ({ default: m.LoadingText })));

function NoRoom({ title, text, retry }: { title: string; text: string; retry?: () => void }) {
  const model = useSession((s) => s.model);
  return (
    <div className="no-room">
      <div className="no-room-text" role="status">
        <h3>{title}</h3>
        <p>{text}</p>
        {retry && (
          <Button kind="line" icon="reset" onClick={retry}>
            Try again
          </Button>
        )}
      </div>
      <Guard what="The floor plan" reset={model}>
        <Suspense fallback={null}>
          <FloorPlan />
        </Suspense>
      </Guard>
    </div>
  );
}

export function RoomBody() {
  const { ui } = useStudio();
  const [webgl] = useState(hasWebgl);
  const state = useUi((s) => s.roomState);
  const model = useSession((s) => s.model);
  useEffect(() => {
    if (webgl) return;
    ui.setState({ roomState: 'no-webgl' });
    expose({ __ready: true });
  }, [webgl, ui]);
  if (!webgl)
    return (
      <NoRoom
        title="This browser cannot draw the 3D room"
        text="WebGL is switched off or missing. The drawing, the controls and the procedures work as usual, and the floor plan below shows where each unit stands. Turn on hardware acceleration in the browser settings to see the room."
      />
    );
  return (
    <Guard
      what="The 3D room"
      reset={model}
      onFail={() => ui.setState({ roomState: 'failed' })}
      fallback={(reason, retry) => (
        <NoRoom
          title="The 3D room could not be made"
          text={`The reason: ${reason}. The drawing still works, and nothing you did is lost.`}
          retry={() => {
            ui.setState({ roomState: 'loading' });
            retry();
          }}
        />
      )}
    >
      <Suspense fallback={null}>
        <RoomStage />
      </Suspense>
      {state === 'loading' && (
        <div className="room-loading" role="status">
          <p>
            <Suspense fallback="Loading the 3D view">
              <LoadingText />
            </Suspense>
          </p>
        </div>
      )}
    </Guard>
  );
}

/** How to walk, in one line, the first time that somebody walks in this browser. */
export function WalkHint() {
  const { ui } = useStudio();
  const show = useUi((s) => s.mode === 'walk' && !s.walked && s.roomState === 'ready');
  const touch = useMedia('(pointer: coarse)');
  useEffect(() => {
    if (!show) return;
    const done = () => ui.setState({ walked: true });
    let steps = 0;
    const key = (e: KeyboardEvent) => {
      // a few steps say that it was understood
      if ((WALK_KEYS.has(e.key.toLowerCase()) || e.key.startsWith('Arrow')) && ++steps > 12) done();
    };
    const pad = (e: PointerEvent) => (e.target as Element).closest?.('.ol3d-stick') && done();
    const t = setTimeout(done, 20_000);
    addEventListener('keydown', key);
    addEventListener('pointerup', pad);
    return () => {
      clearTimeout(t);
      removeEventListener('keydown', key);
      removeEventListener('pointerup', pad);
    };
  }, [show, ui]);
  if (!show) return null;
  return (
    <p className="walk-hint" role="status">
      {touch ? (
        'Walk with the round pad. Drag the picture to look around.'
      ) : (
        <>
          <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or the arrow keys walk. Drag to look around. <kbd>Esc</kbd> ends it.
        </>
      )}
    </p>
  );
}

/** What belongs to the room stands on the room: which model, how to move, what to show. */
export function RoomTools({ compact }: { compact?: boolean }) {
  const studio = useStudio();
  const { ui, session } = studio;
  const s = useUi((x) => x);
  const hasSelection = useSession((x) => x.selected !== null);
  const ready = s.roomState === 'ready';
  const choices = equipmentChoices(s.packs);
  // no product of the pack fits a unit here, so both choices show the same room
  const same = ready && choices.length === 2 && s.packOffers.length === 0;
  const why = 'No unit of this one-line has the ratings of a product in the pack, so the room stays the same.';
  if (s.roomState === 'no-webgl') return null;
  return (
    <div className="pane-tools" role="toolbar" aria-label="Room">
      {s.building?.phase === 'ready' && (
        <Choice
          label="Room"
          value={s.show}
          options={[
            { value: 'built', text: 'Built room' },
            { value: 'building', text: compact ? 'Model' : 'Building model' },
          ]}
          onChange={(show) => ui.setState({ show })}
        />
      )}
      {!compact && choices.length === 2 && !s.building && (
        <Choice
          label="Equipment"
          value={s.equipment}
          options={choices.map((x) => ({ value: x.value, text: x.text, title: same ? why : `${x.note} (U)`, disabled: same }))}
          onChange={(x) => setEquipment(studio, x)}
        />
      )}
      <Choice
        label="Way to move"
        value={s.mode}
        options={[
          { value: 'orbit', text: 'Orbit', title: 'Turn around a point: drag to turn, right drag to move, wheel to come closer' },
          { value: 'walk', text: 'Walk', title: 'Walk at eye height: drag to look, W A S D or arrow keys to move' },
        ]}
        onChange={(mode) => setMode(studio, mode)}
      />
      <Menu
        label="View"
        icon="view"
        align="right"
        entries={[
          { kind: 'check', text: 'Tags on the equipment', checked: s.labels, onPick: () => ui.setState({ labels: !s.labels }) },
          { kind: 'check', text: 'Working space on the floor', checked: s.clearances, onPick: () => ui.setState({ clearances: !s.clearances }) },
          { kind: 'rule' },
          { text: 'Go to the start', key: 'H', disabled: !ready, onPick: () => s.room?.home() },
          { text: 'See the whole plant', key: 'V', disabled: !ready, onPick: () => s.room?.overview() },
          {
            text: 'Stand at the selected item',
            key: 'F',
            disabled: !ready || !hasSelection,
            onPick: () => s.room?.flyTo(session.getState().selected!),
          },
          ...(choices.length
            ? [
                { kind: 'rule' as const },
                { kind: 'heading' as const, text: same ? 'Equipment: no product of the pack fits here' : 'Equipment. U changes it' },
                ...choices.map((x) => ({
                  kind: 'radio' as const,
                  text: x.text,
                  note: x.note,
                  checked: s.equipment === x.value,
                  disabled: same,
                  onPick: () => setEquipment(studio, x.value),
                })),
              ]
            : []),
          { kind: 'rule' },
          { text: 'How this room was made', note: 'What was assumed, and what did not fit', onPick: () => ui.setState({ dialog: 'room-notes' }) },
          { kind: 'rule' },
          { kind: 'heading', text: 'Picture quality' },
          ...(['auto', 'high', 'medium', 'low'] as const).map((q) => ({
            kind: 'radio' as const,
            text: { auto: 'Automatic', high: 'High', medium: 'Medium', low: 'Low, for slow computers' }[q],
            checked: s.quality === q,
            onPick: () => ui.setState({ quality: q }),
          })),
        ]}
      />
      {!compact && (
        <Button title="See the whole plant from above (V)" disabled={!ready} onClick={() => s.room?.overview()}>
          Overview
        </Button>
      )}
    </div>
  );
}
