import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDocument, takeJson } from '../src/app/actions';
import { createStudio } from '../src/app/studio';
import { blankDocument } from '../src/doc/blank';
import { backTo, labelOf, ownLabels } from '../src/doc/labels';
import { sampleById } from '../src/doc/samples';

class Memory {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}
beforeEach(() => vi.stubGlobal('localStorage', new Memory()));

const office = sampleById('commercial-service')!;
const json = (x: object) => JSON.stringify(x);

describe('two drawings with one name', () => {
  it('have two names in the list, in the message and on the way back', () => {
    const s = createStudio(office, false);
    takeJson(s, 'a.json', json({ ...blankDocument(), name: 'sts-one-line' }));
    takeJson(s, 'b.json', json({ ...blankDocument(), name: 'sts-one-line', description: 'the second' }));
    const { own, key, notice } = s.ui.getState();
    expect([...ownLabels(own).values()].sort()).toEqual(['sts-one-line', 'sts-one-line (2)']);
    expect(labelOf(s.session.getState().doc, key, own)).toBe('sts-one-line (2)');
    expect(notice).toMatchObject({ text: 'sts-one-line (2) is open, from b.json.', action: { text: 'Back to sts-one-line' } });
  });
  it('a changed sample is not the sample', () => {
    const s = createStudio(office, false);
    openDocument(s, { ...office, description: 'mine' });
    const { own, key } = s.ui.getState();
    expect(labelOf(s.session.getState().doc, key, own)).toBe(`${office.name} (yours)`);
  });
  it('never "Back to X" inside X', () => {
    expect(backTo('X', 'X')).toBe('Back to the one before');
    expect(backTo('X', 'Y')).toBe('Back to X');
  });
});

describe('a file that cannot be opened', () => {
  it('says everything that is wrong, with ids and without the words of a program', () => {
    const s = createStudio(office, false);
    const nodes = office.nodes.map((n, i) => (i === 3 ? { ...n, typ: 'x' } : n));
    takeJson(s, 'bad.json', json({ ...office, nodes, edges: [...office.edges, { id: 'E-99', from: 'NOPE', to: 'M1' }] }));
    const { dialog, refusedFile } = s.ui.getState();
    expect(dialog).toBe('issues');
    expect(refusedFile!.issues.join(' ')).toMatch(new RegExp(`${office.nodes[3]!.id}.*E-99`));
    expect(refusedFile!.issues.join(' ')).not.toMatch(/Invalid input|expected|received|undefined/);
    expect(new Set(refusedFile!.issues).size).toBe(refusedFile!.issues.length);
    expect(s.session.getState().doc).toBe(office);
  });
  it('a procedure too', () => {
    const s = createStudio(office, false);
    const refused = (steps: object[]) => {
      takeJson(s, 'steps.json', json({ id: 'p', title: 'P', steps }));
      return s.ui.getState().refusedFile!.issues.join(' ');
    };
    const look = { id: '1', title: 'Look', target: 'NOPE' };
    expect(refused([look, { ...look, id: '2', target: 'NADA' }])).toMatch(/step 1 names NOPE.*step 2 names NADA/);
    const shape = refused([
      { ...look, target: 'M1' },
      { id: '2', title: 5, target: 'M1' },
    ]);
    expect(shape).toMatch(/step 2.*title/);
    expect(shape).not.toMatch(/Invalid input|expected string/);
    expect(s.session.getState().doc).toBe(office);
  });
});
