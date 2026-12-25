/** Load a building model, match its elements to the one-line, and let the person correct the match. */
import { SWITCHING, type Model } from '@openline3d/core';
import { notice, showTab } from '../app/actions';
import type { Studio } from '../app/studio';
import type { BuildingJob } from '../app/ui';
import { tagOf } from '../plant/words';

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
  // another document or model took its place: this one has nowhere to go
  const stop = s.ui.subscribe(({ building }) => !building && mine.abort());
  const current = () => running === mine && !mine.signal.aborted;
  try {
    const { loadBuilding, matchTags } = await import('@openline3d/bim');
    const building = await loadBuilding(await file.arrayBuffer(), file.name, {
      signal: mine.signal,
      onProgress: (progress, text) => current() && patch(s, { progress, text }),
    });
    if (!current()) return building.dispose();
    const result = matchTags(s.session.getState().model, building.elements);
    patch(s, { phase: 'ready', progress: 1, text: '', building, result, matches: result.matches });
    s.ui.setState({ show: 'building' });
    if (!result.matches.length) notice(s, 'No equipment tag of this one-line was found in the model. Choose the elements by hand in the Building tab.');
  } catch (e) {
    if (!current()) return;
    patch(s, { phase: 'error', text: e instanceof Error && e.message ? e.message : 'The model could not be read.' });
  } finally {
    stop();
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

/** The buses and devices that stand in a lineup, and the breakers on a generator or a battery: the matcher places them with it. */
const partsOf = (model: Model, id: string) =>
  [...model.nodes.values()].filter((n) => {
    if (n.assembly) return n.assembly === id;
    const beside = [...model.incoming.get(n.node.id)!.map((e) => e.from), ...model.outgoing.get(n.node.id)!.map((e) => e.to)];
    const machine = beside.find((x) => ['generator', 'battery'].includes(model.nodes.get(x)!.node.type));
    return SWITCHING.has(n.node.type) && machine === id;
  });

export function confirmMatch(s: Studio, id: string): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: job.matches.map((m) => (m.id === id ? { ...m, confirmed: true } : m)) });
}
export function confirmSure(s: Studio, from: number): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: job.matches.map((m) => (m.score >= from ? { ...m, confirmed: true } : m)) });
}
/** Place a unit on an element. The devices that were placed only because they are part of it go with it. */
export function choose(s: Studio, id: string, element: string, why: string, confirmed: boolean, score = 1): void {
  const job = s.ui.getState().building!;
  const { model } = s.session.getState();
  const mine = { element, score, confirmed };
  const matches = job.matches.filter((m) => m.id !== id).map((m) => (m.via === id ? { ...m, ...mine } : m));
  // the unit was nowhere until now, and so were its parts
  if (!job.matches.some((m) => m.id === id))
    for (const { node } of partsOf(model, id)) if (!matches.some((m) => m.id === node.id)) matches.push({ id: node.id, why: `Part of ${tagOf(model, id)}.`, via: id, ...mine });
  patch(s, { matches: [...matches, { id, why, ...mine }], picking: null });
}
export function removeMatch(s: Studio, id: string): void {
  const job = s.ui.getState().building!;
  patch(s, { matches: job.matches.filter((m) => m.id !== id && m.via !== id) });
}
export function pickFor(s: Studio, id: string | null): void {
  patch(s, { picking: id });
  if (id) s.ui.setState({ show: 'building' });
}
