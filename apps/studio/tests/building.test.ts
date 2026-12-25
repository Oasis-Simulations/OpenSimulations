/** A building model beside the one-line: which element stands for which unit, and what happens when a person changes that. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TagMatch } from '@openline3d/bim';
import { openDocument } from '../src/app/actions';
import { createStudio } from '../src/app/studio';
import { choose, confirmSure, loadModel, removeMatch } from '../src/building/flow';
import { sampleById } from '../src/doc/samples';

const doc = sampleById('commercial-service')!;
const board: TagMatch = { id: 'MSB', element: 'old', score: 0.9, why: 'The name.' };
const part = (id: string): TagMatch => ({ id, element: 'old', score: 0.9, why: 'Part of MSB.', via: 'MSB' });
function studio(matches: TagMatch[]) {
  const s = createStudio(doc, true);
  s.ui.setState({ building: { name: 'a.ifc', phase: 'ready', progress: 1, text: '', building: null, result: null, matches, picking: null } });
  const at = () => Object.fromEntries(s.ui.getState().building!.matches.map((m) => [m.id, m.element]));
  return { s, at };
}

describe('a lineup in a building model', () => {
  it('takes along the devices that stand in it, and leaves the ones that were placed by themselves', () => {
    const { s, at } = studio([board, part('M1'), { ...part('F1'), element: 'own', via: undefined }]);
    choose(s, 'MSB', 'new', 'The type name.', false, 0.4);
    expect(at()).toEqual({ MSB: 'new', M1: 'new', F1: 'own' });
    removeMatch(s, 'MSB');
    expect(at()).toEqual({ F1: 'own' });
  });
  it('that had no element brings its devices when it gets one', () => {
    const { s, at } = studio([]);
    choose(s, 'MSB', 'new', 'You chose this element.', true);
    const inside = s.session.getState().model.assemblies.get('MSB')!;
    expect(Object.keys(at()).sort()).toEqual(['MSB', ...inside.buses, ...inside.devices].sort());
    expect(new Set(Object.values(at()))).toEqual(new Set(['new']));
  });
  it('a guess that a person tries out stays a guess', () => {
    const { s } = studio([]);
    choose(s, 'MSB', 'new', 'It looks like it.', false, 0.4);
    confirmSure(s, 0.85);
    expect(s.ui.getState().building!.matches.filter((m) => m.confirmed)).toEqual([]);
  });
});

describe('a model that is still loading', () => {
  it('does not come up after another one-line was opened', async () => {
    const s = createStudio(sampleById('server-room')!, true);
    const file = new File([readFileSync(new URL('../../../samples/files/server-room.ifc', import.meta.url))], 'server-room.ifc');
    const loading = loadModel(s, file);
    openDocument(s, doc);
    await loading;
    expect(s.ui.getState()).toMatchObject({ building: null, show: 'built' });
    await loadModel(s, file);
    expect(s.ui.getState()).toMatchObject({ building: { phase: 'ready' }, show: 'building' });
  });
});
