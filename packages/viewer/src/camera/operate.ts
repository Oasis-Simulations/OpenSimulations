/** Opening and closing at the equipment: which part of the selected device takes the click, and what the tag says. Pure. */
import type { V3 } from '@openline3d/core';
import { FEED_POSITION } from '@openline3d/session';
import { rayBox, type Target } from '../space/targets';
import type { Shown } from '../overlay/tones';

type Contacts = Pick<Shown, 'position' | 'positionKnown' | 'operate' | 'closeRefused'>;
/**
 * Only a plain open or closed device can be worked with one click; a transfer switch has more than two
 * answers. A device whose position a live feed reports is worked in the field and never here, and one
 * that an interlock holds open is not offered to be closed.
 */
export const canOperate = (v: Contacts | null): boolean => v?.operate === 'here' && v.positionKnown && (v.position === 'closed' || (v.position === 'open' && !v.closeRefused));
export function hintFor(v: Contacts | null): string {
  if (v?.operate === 'feed') return FEED_POSITION;
  if (v?.operate === 'here' && v.positionKnown && v.position === 'open' && v.closeRefused) return v.closeRefused;
  return canOperate(v) ? `Click the handle to ${v!.position === 'closed' ? 'open' : 'close'}` : '';
}

/** Share of the face around the handle or the pushbuttons when a unit does not say where they are. */
const MIDDLE = 0.76;
/** What of a device takes the click: its handle, or the middle of its door. */
export function handleOf(targets: readonly Target[], id: string): Target | null {
  const mine = targets.filter((t) => t.id === id);
  const handle = mine.find((t) => t.part === 'handle');
  if (handle) return handle;
  const cell = mine.filter((t) => t.part === 'cell').sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0];
  return cell ? { ...cell, size: [cell.size[0] * MIDDLE, cell.size[1] * MIDDLE, cell.size[2]] } : null;
}
export function onHandle(targets: readonly Target[], id: string, o: V3, d: V3): boolean {
  const h = handleOf(targets, id);
  return !!h && rayBox(h, o, d, 0.015) !== null;
}
