/** The words that a refused document or message gives back. A hint that names the opposite state is worse than none. */
import { describe, expect, it } from 'vitest';
import { ASSEMBLY_KINDS, ExternalPatchesSchema, EXPECT_STATES, mistakesOf, NODE_TYPES, parseOneLine, PORTS } from '../src/index';

const base = {
  schema: 'open-line-3d/1',
  id: 'd',
  name: 'd',
  nodes: [
    { id: 'U', type: 'utility' },
    { id: 'CB', type: 'breaker' },
    { id: 'T', type: 'ats' },
  ],
  edges: [{ from: 'U', to: 'CB' }],
};
const says = (patch: object): string => {
  const r = parseOneLine({ ...base, ...patch });
  return r.ok ? '' : r.issues.map((i) => i.text).join('\n');
};
const node = (x: object) => says({ nodes: [{ id: 'U', type: 'utility' }, { id: 'CB', type: 'breaker', ...x }] }); // prettier-ignore
const feed = (x: object) => {
  const r = ExternalPatchesSchema.safeParse({ CB: x });
  return r.success ? r.data : mistakesOf(r.error.issues, { CB: x }, ([id, ...field]) => ({ name: String(id), ids: [], field })).map((m) => m.text)[0]!;
};
const expects = (state: string) => says({ procedures: [{ id: 'p', title: 'p', steps: [{ id: '1', target: 'CB', title: 's', expect: { id: 'CB', state } }] }] });
const hinted = (text: string) => /Did you mean "([^"]+)"/.exec(text)?.[1] ?? null;

describe('a state from a feed', () => {
  it.each([
    ['de-energized', 'dead'],
    ['deenergized', 'dead'],
    ['De-Energised', 'dead'],
    ['DEAD', 'dead'],
    ['energized', 'energized'],
    ['Energised', 'energized'],
    ['live', 'energized'],
    ['Unknown', 'unknown'],
  ])('takes %s as %s', (word, state) => expect(feed({ state: word })).toEqual({ CB: { state } }));
  it('does not guess what "off" and "on" are about, and names the words that it takes', () => {
    for (const word of ['off', 'on', 'OFF']) {
      const text = feed({ state: word });
      expect(text).toMatch(/It must be "energized", "dead" or "unknown"\./);
      expect(text).toContain(/^on$/i.test(word) ? 'can mean a closed breaker or voltage' : 'can mean an open breaker or no voltage');
      expect(hinted(text as string)).toBeNull();
    }
  });
  it('still takes a value back and leaves out what is not sent', () => {
    expect(feed({ state: null })).toEqual({ CB: { state: null } });
    expect(feed({ position: 'open' })).toEqual({ CB: { position: 'open' } });
  });
});

describe('no hint names the opposite', () => {
  /** what a word means, for every word that is a state, a position or a source, in every way that people write it */
  const MEANS: Record<string, readonly string[]> = {
    dead: ['de-energized', 'deenergized', 'De Energised', 'de-energised', 'denergized', 'un-energized', 'not energized', 'unenergized', 'non-energized', 'DEAD', 'dead bus'],
    energized: ['energised', 'Energized', 'live', 'energzied', 're-energized'],
    open: ['OPEN', 'opened', 'not closed', 'unclosed', 'normally open', 'opne', 'off'],
    closed: ['CLOSED', 'close', 'not open', 'unopened', 'reclosed', 'normally closed', 'on'],
  };
  const all = Object.entries(MEANS).flatMap(([is, words]) => words.map((w) => [w, is] as const));
  it.each(all)('%s is never answered with anything but %s', (word, is) => {
    const texts = [feed({ state: word }), feed({ position: word }), node({ normal: word }), expects(word)].filter((x): x is string => typeof x === 'string');
    for (const t of texts) if (hinted(t)) expect(hinted(t), t).toBe(is);
  });
  it('and none for a source or an input that only looks like another one', () => {
    for (const word of ['s3', 'feedC', 'non-emergency', 'emergancy', 'abnormal', 'input2', 'norm'])
      expect(hinted(says({ edges: [{ from: 'U', to: 'T', port: word }] })), word).toBeNull();
    for (const word of ['on-source-3', 'off-normal', 'not-on-battery', 'on-inverted']) expect(hinted(expects(word)), word).toBeNull();
  });
  it('gives each word back when only the case or the dashes differ', () => {
    for (const w of EXPECT_STATES) expect(hinted(expects(` ${w.toUpperCase()}`)), w).toBe(w);
    for (const w of PORTS) expect(hinted(says({ edges: [{ from: 'U', to: 'T', port: `${w}-` }] })), w).toBe(w);
  });
});

describe('a kind of item', () => {
  it.each([
    ['Breaker', 'breaker'],
    ['transfomer', 'transformer'],
    ['transfer switch', 'ats'],
    ['static switch', 'sts'],
    ['XFMR', 'transformer'],
    ['circuit breaker', 'breaker'],
    ['switchgear', null],
    ['switchboard', null],
  ])('%s: %s', (word, is) => expect(hinted(node({ type: word }))).toBe(is));
  it('does not choose between two that are equally near', () => {
    expect(hinted(says({ assemblies: [{ id: 'A', kind: 'hv-switchgear' }] }))).toBeNull();
    expect(hinted(says({ assemblies: [{ id: 'A', kind: 'mv switchgear' }] }))).toBe('mv-switchgear');
    for (const w of NODE_TYPES) expect(hinted(node({ type: w.toUpperCase() })), w).toBe(w);
    for (const w of ASSEMBLY_KINDS) expect(hinted(says({ assemblies: [{ id: 'A', kind: w.toUpperCase() }] })), w).toBe(w);
  });
});

describe('a field with another name', () => {
  it.each([
    ['power', 'rating.kw'],
    ['kw', 'rating.kw'],
    ['voltage', 'rating.v'],
    ['amps', 'rating.a'],
    ['position', 'normal'],
    ['lineup', 'in'],
  ])('%s belongs into %s', (word, field) => expect(hinted(node({ [word]: 5 }))).toBe(field));
  it('says where the connections stand', () => {
    for (const word of ['fedFrom', 'feeds', 'connectedTo', 'upstream']) expect(node({ [word]: 'U' }), word).toContain('What feeds what stands in "edges"');
    expect(hinted(says({ connections: [] }))).toBe('edges');
    expect(hinted(says({ items: [] }))).toBe('nodes');
  });
});
