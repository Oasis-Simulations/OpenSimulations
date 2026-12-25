/** Load a building model, match its elements to the one-line, and let the person correct the match. */
import type { TagMatch } from '@openline3d/bim';
import { notice, showTab } from '../app/actions';
import type { Studio } from '../app/studio';
import type { BuildingJob } from '../app/ui';

let running: AbortController | null = null;

function patch(s: Studio, p: Partial<BuildingJob>): void {
  const { building } = s.ui.getState();
  if (building) s.ui.setState({ building: { ...building, ...p } });
}

export async function loadModel(s: Studio, file: File): Promise<void> {
  running?.abort();
  const mine = new AbortController();
  running = mine;
  s.ui.getState().building?.building?.dispose();
  s.ui.setState({
    building: { name: file.name, phase: 'loading', progress: 0, text: 'Reading the file', building: null, result: null, matches: [], picking: null },
    show: 'built',
  });
  showTab(s, 'building');
  try {
    const { loadBuilding, matchTags } = await import('@openline3d/bim');
    const building = await loadBuilding(await file.arrayBuffer(), file.name, {
      signal: mine.signal,
      onProgress: (progress, text) => running === mine && patch(s, { progress, text }),
    });
    if (running !== mine) return building.dispose();
    const result = matchTags(s.session.getState().model, building.elements);
    patch(s, { phase: 'ready', progress: 1, text: '', building, result, matches: result.matches });
    s.ui.setState({ show: 'building' });
    if (!result.matches.length) notice(s, 'No equipment tag of this one-line was found in the model. Choose the elements by hand in the Building tab.');
  } catch (e) {
    if (running !== mine || mine.signal.aborted) return;
    patch(s, { phase: 'error', text: e instanceof Error && e.message ? e.message : 'The model could not be read.' });
  }
}

export function closeModel(s: Studio): void {
  running?.abort();
  running = null;
  const job = s.ui.getState().building;
  s.ui.setState({ building: null, show: 'built', tab: 'item' });
  // the room lets go of the object first
  setTimeout(() => job?.building?.dispose(), 0);
}

const other = (matches: readonly TagMatch[], id: string) => matches.filter((m) => m.id !== id);

export function confirmMatch(s: Studio, id: string): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: job.matches.map((m) => (m.id === id ? { ...m, confirmed: true } : m)) });
}
export function confirmSure(s: Studio, from: number): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: job.matches.map((m) => (m.score >= from ? { ...m, confirmed: true } : m)) });
}
export function choose(s: Studio, id: string, element: string, why: string, confirmed: boolean): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: [...other(job.matches, id), { id, element, score: 1, why, confirmed }], picking: null });
}
export function removeMatch(s: Studio, id: string): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: other(job.matches, id) });
}
export function pickFor(s: Studio, id: string | null): void {
  patch(s, { picking: id });
  if (id) s.ui.setState({ show: 'building' });
}
