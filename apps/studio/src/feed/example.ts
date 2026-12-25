/** What another system would send of this one-line in normal operation, for somebody who wants to see a feed work. */
import { SWITCHING, type ExternalPatches } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';

/** Seconds for which the example counts as current. It comes in once, and nobody sends the next one. */
export const EXAMPLE_S = 3600;

/**
 * Every position, and whether each bus and each automatic unit has voltage. With the positions alone the plant would
 * not know where the transfer switches and the UPS stand, and half of the drawing would be unknown for over a minute.
 */
export function exampleFeed({ model, views }: Pick<SessionState, 'model' | 'views'>): ExternalPatches {
  const out: ExternalPatches = {};
  for (const [id, { node }] of model.nodes) {
    const { position, tone } = views[id]!;
    if (SWITCHING.has(node.type)) {
      if (position === 'open' || position === 'closed') out[id] = { position };
    } else if (node.type !== 'load' && (tone === 'live' || tone === 'dead')) out[id] = { state: tone === 'live' ? 'energized' : 'dead' };
  }
  return out;
}
/** One item in a line: a list of fifty is easier to read, and to change, than two hundred lines. */
export const feedText = (x: ExternalPatches): string =>
  `{\n${Object.entries(x)
    .map(([id, v]) => `  ${JSON.stringify(id)}: ${JSON.stringify(v)}`)
    .join(',\n')}\n}`;
