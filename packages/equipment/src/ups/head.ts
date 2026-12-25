import { useMemo } from 'react';
import { useSession, type SessionState, type Side } from '@openline3d/session';
import { Hmi, UI } from '../shared/critical/hmi';
import { sideOf as sideIn } from '../shared/critical/live';
import { NOT_KNOWN } from '../shared/known';

/** One connection of a device: live, dead, or not known because a live feed does not know something. */
export const sideOf = (s: SessionState, id: string, terminal: string): Side => sideIn(s.solution, id, terminal);
export { useSide } from '../shared/critical/live';

/** The input of a UPS has a supply. A closed maintenance bypass also puts the UPS's own output there, and that feeds no rectifier. */
export const inputSupplied = (s: SessionState, id: string): boolean => sideOf(s, id, 'input') === 'live' && s.solution.nodes[id]?.senses?.input === true;

/** What a display shows: values, `null` for a dark glass, or `unknown` when nobody can tell. */
export type Shown<T> = T | null | 'unknown';
/** A reading of the running plant. The cabinet draws again only when something in it changes. */
export function useReading<T>(read: (s: SessionState) => T): T {
  const text = useSession((s) => JSON.stringify(read(s)));
  return useMemo(() => JSON.parse(text) as T, [text]);
}

/** A long tag loses its middle, because tags of one project differ at the end. */
export function shortTag(tag: string, most = 20): string {
  if (tag.length <= most) return tag;
  const tail = Math.ceil((most - 1) * 0.6);
  return `${tag.slice(0, most - 1 - tail).trimEnd()}…${tag.slice(-tail).trimStart()}`;
}

/**
 * Top line of a display: the tag, the state and, when something needs attention, what it is. Amber when the state is
 * not the normal one. `most` is the room of the tag beside a note.
 */
export function stateHead(s: Hmi, tag: string, state: string, note: string | null, normal: boolean, most = 40) {
  if (!note) return s.head(shortTag(tag), state, normal);
  s.rect(0, 0, 100, 9.5, normal ? UI.panel : UI.warn);
  const c = normal ? UI.ink : UI.dark;
  s.text(shortTag(tag), 3, 5, 5.2, { c, bold: 800, max: most });
  s.text(state, 97, 2.9, 3.9, { c, bold: 800, align: 'right', max: 54 });
  s.text(note, 97, 6.8, 3.7, { c, bold: 700, align: 'right', max: 54 });
}

/** The whole display when nobody can tell the state: a guess in figures would be worse than none. */
export function drawNotKnown(g: CanvasRenderingContext2D, W: number, H: number, tag: string) {
  const s = new Hmi(g, W, H);
  s.rect(0, 0, 100, s.h, '#4a4e54');
  s.text(shortTag(tag), 50, s.h * 0.3, 7, { c: '#d6d9dd', align: 'center', bold: 800, max: 90 });
  s.text(NOT_KNOWN, 50, s.h * 0.58, 10, { c: '#ffffff', align: 'center', bold: 800, max: 90 });
}
export const drawDark = (g: CanvasRenderingContext2D, W: number, H: number) => {
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
};
