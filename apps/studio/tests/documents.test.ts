import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildModel, DOUBT, parseOneLine, type OneLine } from '@openline3d/core';
import { forgetDocument, goBack, openDocument, openOwn, renameOwn, setProcedures, takeFiles, takeJson, takeProcedure } from '../src/app/actions';
import { DOUBT as SHEET_DOUBT, doubts } from '@openline3d/sheet';
import { createStudio } from '../src/app/studio';
import { blankDocument } from '../src/doc/blank';
import { afterReview, confirmReadings, doubleTags, uncheckedOf, wayTo } from '../src/doc/remarks';
import { SAMPLES, sampleById } from '../src/doc/samples';
import { ownList, readOpen, ROOM, save } from '../src/doc/storage';
import { acceptDraft } from '../src/importer/flow';

class Memory {
  map = new Map<string, string>();
  getItem = (k: string) => this.map.get(k) ?? null;
  setItem = (k: string, v: string) => void this.map.set(k, v);
  removeItem = (k: string) => void this.map.delete(k);
}
beforeEach(() => vi.stubGlobal('localStorage', new Memory()));

const doc = sampleById('data-hall-2n')!;
const office = sampleById('commercial-service')!;
const own = (name: string): OneLine => ({ ...blankDocument(), name });
const studio = () => createStudio(doc, false);
const said = (s: ReturnType<typeof studio>) => s.ui.getState().notice?.text ?? '';

describe('own one-lines', () => {
  it('stay when another one is opened, each under its own key', () => {
    const s = studio();
    openDocument(s, own('First'));
    openDocument(s, own('Second'));
    openDocument(s, office);
    expect(
      ownList()
        .map((e) => e.name)
        .sort(),
    ).toEqual(['First', 'Second']);
    expect(s.ui.getState().key).toBeNull();
    openOwn(s, ownList().find((e) => e.name === 'First')!.key);
    expect(s.session.getState().doc.name).toBe('First');
    goBack(s);
    expect(s.session.getState().doc).toBe(office);
  });
  it('are not the sample with the same id', () => {
    const s = studio();
    const mine: OneLine = { ...office, origin: { kind: 'import', file: 'commercial-service.pdf' } };
    openDocument(s, mine);
    expect(SAMPLES.includes(s.session.getState().doc)).toBe(false);
    expect(s.ui.getState().key).not.toBeNull();
    // a sample that comes back unchanged from a file is the sample
    takeJson(s, 'x.json', JSON.stringify(office));
    expect(s.session.getState().doc).toBe(office);
    expect(s.ui.getState().key).toBeNull();
  });
  it('are opened once and kept once, and come back after a reload', () => {
    const s = studio();
    openDocument(s, own('Twice'));
    openDocument(s, office);
    openDocument(s, own('Twice'));
    expect(ownList()).toHaveLength(1);
    expect(readOpen()).toMatchObject({ doc: { name: 'Twice' } });
    openDocument(s, office);
    expect(readOpen()).toEqual({ sample: 'commercial-service' });
  });
  it('can be renamed and removed', () => {
    const s = studio();
    openDocument(s, own('Old'));
    const { key } = s.ui.getState();
    renameOwn(s, key!, 'New');
    expect(s.session.getState().doc.name).toBe('New');
    expect(ownList()[0]).toMatchObject({ key, name: 'New' });
    openDocument(s, own('Other'));
    renameOwn(s, key!, 'Newer');
    expect(s.session.getState().doc.name).toBe('Other');
    expect(readOpen()).toMatchObject({ doc: { name: 'Other' } });
    forgetDocument(s, key!);
    expect(ownList().map((e) => e.name)).toEqual(['Other']);
  });
  it('a change to a sample becomes an own one-line, the sample stays', () => {
    const s = studio();
    setProcedures(s, []);
    expect(ownList()).toHaveLength(1);
    expect(sampleById('data-hall-2n')!.procedures.length).toBeGreaterThan(0);
  });
  it('that do not fit are open but not kept, and the message says so', () => {
    const s = studio();
    const big = (name: string): OneLine => ({
      ...own(name),
      nodes: Array.from({ length: 9000 }, (_, i) => ({ id: `B${i}`, type: 'bus' as const, name: 'x'.repeat(110) })),
      edges: [],
    });
    const a = JSON.stringify(big('a')).length;
    for (let i = 0; (i + 1) * a < ROOM; i++) expect(save(big(`a${i}`), null).state).toBe('saved');
    expect(save(big('last'), null).state).toBe('full');
    openDocument(s, { ...own('Late'), description: 'y'.repeat(1900), drawing: { notes: Array.from({ length: 2400 }, () => 'z'.repeat(390)) } });
    expect(s.session.getState().doc.name).toBe('Late');
    expect(said(s)).toMatch(/not kept.*Remove a one-line/);
  });
  it('takes over the one document of an earlier version', () => {
    localStorage.setItem('open-line-3d.document', JSON.stringify({ doc: own('Before'), savedAt: '2026-01-01T00:00:00Z' }));
    expect(ownList()).toMatchObject([{ name: 'Before' }]);
    expect(readOpen()).toMatchObject({ doc: { name: 'Before' } });
    expect(ownList()).toHaveLength(1);
  });
});

describe('files that cannot be opened', () => {
  const file = (name: string, text: string) => new File([text], name);
  it('say why', async () => {
    const s = studio();
    for (const f of [file('a.dwg', 'x'), file('a.json', '{'), file('a.json', '{"a":1}'), file('a.json', '[]'), file('a.json', 'null'), file('a.json', '')]) {
      s.ui.setState({ notice: null });
      await takeFiles(s, [f]);
      expect(said(s), f.name).toContain(f.name);
    }
    expect(s.session.getState().doc).toBe(doc);
  });
  it('that parse but cannot run leave the open one alone', () => {
    const s = studio();
    const bomb = { ...own('Bomb') };
    Object.defineProperty(bomb, 'automation', {
      get: () => {
        throw new Error('a ring without an end');
      },
    });
    openDocument(s, bomb);
    expect(said(s)).toContain('a ring without an end');
    expect(s.session.getState().doc).toBe(doc);
  });
});

describe('readings that nobody checked', () => {
  const read = (() => {
    const d = blankDocument();
    return {
      ...d,
      origin: { kind: 'import' as const, file: 'x.pdf', reviewed: false },
      nodes: d.nodes.map((n, i) => ({ ...n, source: { confidence: i < 2 ? 0.5 : 0.95 } })),
      edges: d.edges.map((e, i) => ({ ...e, confidence: i ? 0.99 : 0.4 })),
    } satisfies OneLine;
  })();
  it('are counted, and the drawing is not reviewed', () => {
    expect(uncheckedOf(read).map((x) => x.id)).toEqual(['UTIL', 'T-1', 'UTIL>T-1']);
    expect(afterReview(read, read).origin).toMatchObject({ reviewed: false, file: 'x.pdf' });
  });
  it('are the same ones that the editor asks about', () => {
    expect(DOUBT).toBe(SHEET_DOUBT);
    expect(
      uncheckedOf(read)
        .map((x) => x.id)
        .sort(),
    ).toEqual(
      doubts(read)
        .map((x) => x.id)
        .sort(),
    );
  });
  it('are answered by a confirmation or a correction, not by moving', () => {
    const moved = { ...read, nodes: read.nodes.map((n) => ({ ...n, pos: { x: 1, y: 2 } })) };
    expect(uncheckedOf(afterReview(read, moved))).toHaveLength(3);
    const corrected = { ...read, nodes: read.nodes.map((n) => (n.id === 'UTIL' ? { ...n, tag: 'GRID' } : n)) };
    expect(uncheckedOf(afterReview(read, corrected)).map((x) => x.id)).toEqual(['T-1', 'UTIL>T-1']);
    expect(afterReview(read, confirmReadings(corrected, new Set(['T-1', 'UTIL>T-1']))).origin!.reviewed).toBe(true);
  });
  it('none asked is not the same as checked', () => {
    const sure = confirmReadings(read, new Set(read.nodes.map((n) => n.id).concat('UTIL>T-1')));
    expect(afterReview(sure, sure).origin!.reviewed).toBe(false);
  });
  it('stay marked in the document that is built and kept', () => {
    const s = studio();
    const job = {
      file: null,
      phase: 'review' as const,
      progress: 1,
      text: '',
      pages: null,
      page: 1,
      result: { doc: read, issues: [], notes: [] },
      draft: read,
      purpose: 'import' as const,
    };
    s.ui.setState({ importing: job });
    acceptDraft(s);
    expect(uncheckedOf(s.session.getState().doc)).toHaveLength(3);
    expect(said(s)).toContain('3 readings of the drawing are not checked');
    expect(parseOneLine(readOpen() && (readOpen() as { doc: OneLine }).doc).ok).toBe(true);
  });
});

describe('tags that name several items', () => {
  it('are listed with the way to each', () => {
    const model = buildModel({ ...office, nodes: office.nodes.map((n) => (['F1', 'F2', 'F3'].includes(n.id) ? { ...n, tag: 'MCCB TP' } : n)) });
    expect(doubleTags(model)).toEqual([{ tag: 'MCCB TP', ids: ['F1', 'F2', 'F3'] }]);
    const ways = ['F1', 'F2', 'F3'].map((id) => wayTo(model, id));
    expect(new Set(ways).size).toBe(3);
    expect(ways[0]).toMatch(/^in MSB, feeds /);
  });
  it('the samples have none', () => {
    for (const d of SAMPLES) expect(doubleTags(buildModel(d)), d.name).toEqual([]);
  });
});

it('a procedure that expects a state of a lineup is refused with a way out', () => {
  const s = studio();
  const steps = (id: string) => ({ id: 'p', title: 'P', steps: [{ id: '1', target: 'MSB-A', title: 'Look', expect: { id, state: 'energized' } }] });
  expect(takeProcedure(s, steps('MSB-A'))).toEqual(['Procedure p, step 1 expects a state of the lineup MSB-A. Name one of its buses or devices.']);
  expect(takeProcedure(s, steps('52-M-A'))).toEqual([]);
});
