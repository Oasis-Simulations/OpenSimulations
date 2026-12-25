/**
 * Lead the editor to an item. The editor has no prop for this yet, so it gets the same key presses
 * and the same click that a person would give it.
 */
import type { OneLine } from '@openline3d/core';
import { READ } from '@openline3d/layout';
import type { Shown } from './CheckPanel';

const find = (root: Element, attr: string, id: string) => root.querySelector<SVGElement>(`.ols-svg [${attr}="${CSS.escape(id)}"]`);
const press = (at: Element, key: string) => at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

export function showInEditor(root: Element, doc: OneLine, { kind, id }: Shown): void {
  const e = kind === 'edge' ? doc.edges.find((x) => x.id === id) : undefined;
  const node = find(root, 'data-id', e ? e.to : id);
  if (!node) return;
  // the enlarged cut of the page has no room on a phone, so there the drawing itself comes closer
  if (matchMedia('(max-width: 760px)').matches) for (let i = 0; i < 20 && ((node as SVGGraphicsElement).getScreenCTM?.()?.a ?? 1) < READ; i++) press(node, '+');
  // one item on and one back: this selects the item and moves the drawing until it is in view
  press(node, 'n');
  press(root.ownerDocument.activeElement ?? node, 'p');
  if (e) find(root, 'data-edge', id)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

/** The item or connection under a click, or the item that got the focus. */
export function shownAt(target: EventTarget): Shown | null {
  if (!(target instanceof Element)) return null;
  const node = target.closest('.ols-svg [data-id]')?.getAttribute('data-id');
  if (node) return { kind: 'node', id: node };
  const edge = target.closest('.ols-svg [data-edge]')?.getAttribute('data-edge');
  return edge ? { kind: 'edge', id: edge } : null;
}
