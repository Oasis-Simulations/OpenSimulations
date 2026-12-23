import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as core from '@openline3d/core';
import * as session from '../src/index';

const SAMPLES = ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'];
const open = (id: string) => {
  const r = core.parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(id);
  return session.createSession(r.doc);
};
const pick = (views: Readonly<Record<string, session.NodeView>>) =>
  Object.fromEntries(Object.values(views).map((v) => [v.id, [v.tone, v.lineState, v.loadState, v.position, v.kw]]));

describe('what the software never does', () => {
  it('1. says that something may be touched, that it is isolated or verified', () => {
    const forbidden = /\bsafe(ly)?\b|isolat|verified|\btouch|zero energy|may be worked|\bpermit|lock ?out/i;
    for (const id of SAMPLES) {
      const s = open(id);
      const said = new Set<string>();
      const note = () => {
        for (const e of s.getState().events) said.add(e.text);
        for (const f of s.getState().solution.findings) said.add(f.text);
        const r = s.getState().refused;
        if (r) said.add(r.reason);
      };
      const { model, apply, advance } = s.getState();
      const kinds: core.Command[] = [];
      for (const { node } of model.nodes.values()) {
        kinds.push(
          { cmd: 'switch.set', id: node.id, to: 'open' },
          { cmd: 'switch.trip', id: node.id },
          { cmd: 'switch.rack', id: node.id, to: 'out' },
          { cmd: 'switch.set', id: node.id, to: 'closed' },
        );
        kinds.push(
          { cmd: 'switch.reset', id: node.id },
          { cmd: 'switch.rack', id: node.id, to: 'in' },
          { cmd: 'utility.set', id: node.id, on: false },
          { cmd: 'gen.stop', id: node.id },
        );
        kinds.push(
          { cmd: 'gen.start', id: node.id },
          { cmd: 'ups.set', id: node.id, to: 'off' },
          { cmd: 'ats.mode', id: node.id, to: 'manual' },
          { cmd: 'sts.transfer', id: node.id, to: 's2' },
        );
      }
      for (const c of kinds) {
        apply(c);
        note();
      }
      advance(60);
      note();
      expect(said.size).toBeGreaterThan(20);
      for (const x of said) expect(x).not.toMatch(forbidden);
    }
    for (const t of Object.values(session.TONES)) expect(t.word).not.toMatch(forbidden);
  });
  it('2. works out where to isolate or which locks to hang', () => {
    for (const name of [...Object.keys(core), ...Object.keys(session)]) expect(name).not.toMatch(/isolat|loto|permit|lockout|zeroEnergy/i);
  });
  it('3. shows locks that nobody reported, or draws a conclusion from them', () => {
    for (const id of SAMPLES) {
      const s = open(id);
      expect(Object.values(s.getState().views).every((v) => v.lockCount === 0 && v.label === null)).toBe(true);
      const before = pick(s.getState().views);
      const sw = Object.values(s.getState().views).find((v) => v.position === 'closed')!.id;
      s.getState().feed({ [sw]: { lockCount: 5 } });
      expect(s.getState().views[sw]!.lockCount).toBe(5);
      expect(pick(s.getState().views)).toEqual(before);
      expect(s.getState().solution.findings).toEqual([]);
    }
  });
  it('4. shows an arc flash value without the name of its study', () => {
    const { doc } = open('commercial-service').getState();
    const lineup = doc.assemblies[0]!;
    const with_ = (arcFlash: object) => core.parseOneLine({ ...doc, assemblies: [{ ...lineup, arcFlash }, ...doc.assemblies.slice(1)] }).ok;
    expect(with_({ boundaryM: 1.2 })).toBe(false);
    expect(with_({ boundaryM: 1.2, study: '' })).toBe(false);
    expect(with_({ boundaryM: 1.2, study: 'Study 12' })).toBe(true);
  });
  it('5. invents a reading', () => {
    const { doc } = open('server-room').getState();
    const s = session.createSession({ ...doc, nodes: doc.nodes.map((n) => (n.id === 'CRAH-1' ? { ...n, rating: { v: 480 } } : n)) });
    expect(s.getState().views['CRAH-1']).toMatchObject({ tone: 'live', kw: 0, loadKnown: false });
    expect(s.getState().views['CRAH-2']!.loadKnown).toBe(true);
  });
  it('6. operates what a feed holds', () => {
    const s = open('industrial-mv');
    s.getState().feed({ '52-T': { position: 'closed' } });
    for (const c of [
      { cmd: 'switch.set', id: '52-T', to: 'open' },
      { cmd: 'switch.trip', id: '52-T' },
      { cmd: 'switch.reset', id: '52-T' },
      { cmd: 'switch.rack', id: '52-T', to: 'out' },
    ] as core.Command[])
      expect(s.getState().apply(c), c.cmd).toMatchObject({ ok: false, reason: expect.stringMatching(/follows the live feed/) });
  });
});

describe('the four states', () => {
  it('green needs every side without a source, in every sample, whatever is switched off', () => {
    for (const id of SAMPLES) {
      const s = open(id);
      const { model, plant } = s.getState();
      for (const n of model.nodes.values()) {
        if (n.node.type === 'breaker') s.getState().apply({ cmd: 'switch.set', id: n.node.id, to: 'open' });
        else if (n.node.type === 'utility') s.getState().apply({ cmd: 'utility.set', id: n.node.id, on: false });
        for (const v of Object.values(s.getState().views)) {
          const ends = Object.values(plant.solution.nodes[v.id]!.terminals);
          if (v.tone === 'dead')
            expect(
              ends.every((t) => !t.live),
              `${id} ${v.id}`,
            ).toBe(true);
          if (v.type === 'battery') expect(v.tone).toBe('live');
        }
      }
    }
  });
});
