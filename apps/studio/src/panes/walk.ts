/** Walking needs the keyboard in the room, so changing to it moves the focus there. */
import type { CameraMode } from '@openline3d/viewer';
import type { Studio } from '../app/studio';

/** Letters and arrows that walk. No shortcut of the page may use them. */
export const WALK_KEYS: ReadonlySet<string> = new Set(['w', 'a', 's', 'd', 'q', 'e']);

export const focusRoom = () => document.querySelector<HTMLElement>('.room-3d')?.focus({ preventScroll: true });

/** Give the room the keyboard, and the key that was just pressed, so that the first press already walks. */
export function walkOn(e: KeyboardEvent): void {
  const room = document.querySelector<HTMLElement>('.room-3d');
  if (!room || room.contains(document.activeElement)) return;
  focusRoom();
  if (room.contains(document.activeElement)) room.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, shiftKey: e.shiftKey, bubbles: true }));
}

export function setMode(s: Studio, mode: CameraMode): void {
  s.ui.setState({ mode });
  // after the button that was pressed has taken the focus
  if (mode === 'walk') requestAnimationFrame(focusRoom);
}
