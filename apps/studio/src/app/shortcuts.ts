import { setMode, WALK_KEYS, walkOn } from '../panes/walk';
import type { EmbedControl, Panes } from '../embed/params';
import { PACED } from '../plant/words';
import { notice, showTab, toggleEquipment } from './actions';
import type { Studio } from './studio';

/** Shown on the help sheet, and the only list of them. Letters that walk (panes/walk.ts) stay free, and so does O, which works a breaker on the drawing. */
export const SHORTCUTS: readonly { keys: string; text: string }[] = [
  { keys: '/', text: 'Find a tag' },
  { keys: '1', text: 'Drawing only' },
  { keys: '2', text: 'Both panes' },
  { keys: '3', text: 'Room only' },
  { keys: 'F', text: 'Stand at the selected item' },
  { keys: 'H', text: 'Go to the start of the room' },
  { keys: 'V', text: 'See the whole plant' },
  { keys: 'M', text: 'Change between orbit and walk' },
  { keys: 'L', text: 'Tags on the equipment' },
  { keys: 'U', text: 'Change between the open units and your pack' },
  { keys: 'P', text: 'Pause or run the model' },
  { keys: 'N', text: 'Next step of the procedure' },
  { keys: 'B', text: 'Previous step' },
  { keys: 'I', text: 'Show or hide the panels' },
  { keys: 'Esc', text: 'Clear the selection' },
  { keys: '?', text: 'This sheet' },
];
/** The panes read these themselves, while they have the focus. */
export const PANE_KEYS: typeof SHORTCUTS = [
  { keys: 'Arrows', text: 'Drawing: go along the wires' },
  { keys: 'Enter', text: 'Drawing: select' },
  { keys: 'O', text: 'Drawing: open or close the selected breaker' },
  { keys: '+ - 0', text: 'Drawing: closer, further, whole sheet' },
  { keys: 'W A S D', text: 'Room: walk' },
  { keys: 'Q E', text: 'Room: turn while you walk' },
];

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The keys that an embed with these controls answers: each one belongs to something that is on the screen there. */
export function embedKeys(controls: ReadonlySet<EmbedControl>, panes: Panes): ReadonlySet<string> {
  return new Set([
    ...(controls.has('room') && panes !== 'drawing' ? ['f', 'h', 'v', 'm', 'l', 'u'] : []),
    ...(panes === 'both' ? ['1', '2', '3'] : []),
    ...(controls.has('procedure') ? ['n', 'b'] : []),
    ...(controls.has('clock') ? ['p'] : []),
    ...(controls.has('item') || controls.has('procedure') ? ['i'] : []),
    'Escape',
  ]);
}

/** `only`: the keys that work here, when not all of them do. */
export function onShortcut(s: Studio, e: KeyboardEvent, only?: ReadonlySet<string>): void {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
  const ui = s.ui.getState();
  // an open dialog or the editor has keys of its own
  if (ui.dialog || ui.importing) return;
  const x = s.session.getState();
  const step = (by: number) => {
    if (x.procedure) x.goTo(x.procedure.index + by);
  };
  // someone who walks and then used a button presses W again: the room gets the keyboard back
  if (ui.mode === 'walk' && !ui.full?.startsWith('drawing') && WALK_KEYS.has(e.key.toLowerCase())) return walkOn(e);
  const actions: Record<string, () => void> = {
    '/': () => document.getElementById('find-tag')?.focus(),
    '1': () => s.ui.setState({ full: 'drawing', narrow: 'drawing' }),
    '2': () => s.ui.setState({ full: null }),
    '3': () => s.ui.setState({ full: 'room', narrow: 'room' }),
    f: () => x.selected && ui.room?.flyTo(x.selected),
    h: () => ui.room?.home(),
    v: () => ui.room?.overview(),
    m: () => setMode(s, ui.mode === 'orbit' ? 'walk' : 'orbit'),
    l: () => s.ui.setState({ labels: !ui.labels }),
    u: () => toggleEquipment(s),
    p: () => (x.paced ? notice(s, PACED) : x.setRunning(!x.running)),
    n: () => (x.procedure ? step(1) : showTab(s, 'procedure')),
    b: () => step(-1),
    i: () => s.ui.setState({ dock: !ui.dock }),
    Escape: () => (ui.building?.picking ? s.ui.setState({ building: { ...ui.building, picking: null } }) : x.select(null)),
    '?': () => s.ui.setState({ dialog: 'keys' }),
  };
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const run = actions[key];
  if (!run || (only && !only.has(key))) return;
  e.preventDefault();
  run();
}
