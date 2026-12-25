/** Single values from the running plant, so a cabinet draws again only when one of them changes. */
import type { Solution } from '@openline3d/core';
import { useSession, type Side } from '@openline3d/session';

/** One terminal: a terminal that nobody knows counts as live in `useTerminal`, and as itself here. */
export const sideOf = (s: Solution, id: string, terminal: string): Side => {
  const t = s.nodes[id]?.terminals[terminal];
  return !t?.live ? 'dead' : t.unknown ? 'unknown' : 'live';
};
export const useSide = (id: string, terminal: string): Side => useSession((s) => sideOf(s.solution, id, terminal));
/** Whether a terminal of a device is not dead in the solution. */
export const useTerminal = (id: string, terminal: string): boolean => useSession((s) => !!s.solution.nodes[id]?.terminals[terminal]?.live);
