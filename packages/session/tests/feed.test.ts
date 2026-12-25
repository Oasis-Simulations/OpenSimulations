import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claimsSafety, isReference, looksLikeState, SCHEMA_ID, STATE_COLORS, type ExternalPatches, type OneLineInput } from '@openline3d/core';
import { applyAge, createSession, MAX_FEED_CHARS, MAX_FEED_ITEMS, newsOf, parseFeed, readingTime, takeReadings, type Reading, type Session } from '../src/index';
import { checked } from '../../core/tests/helpers';
import { open } from './open';
import { busy, SLOW } from '../../../tools/testing/pace';

const read = (json: unknown) => createSession(checked(json));
const make = (nodes: OneLineInput['nodes'], edges: [string, string][]) =>
  read({ schema: SCHEMA_ID, id: 't', name: 't', nodes, edges: edges.map(([from, to], i) => ({ id: `e${i}`, from, to })) });
const tone = (s: Session, id: string) => s.getState().views[id]!.tone;
/** Begin a feed and let every device settle, with all that the feed says as it is. */
const begin = (s: Session, states: ExternalPatches) => {
  s.getState().feed(states);
  s.getState().advance(120);
};
const codes = (s: Session) => s.getState().solution.findings.map((f) => f.code);

describe('parseFeed', () => {
  it('takes a message with every field', () => {
    const r = parseFeed('{"52-M-A":{"state":"dead","position":"racked-out","lockCount":2,"label":"Zone 4","color":"#2368c4","at":"2026-01-15T09:30:00+01:00"}}');
    expect(r).toMatchObject({ ok: true, count: 1 });
  });
  it.each([
    ['not JSON', '{'],
    ['a list', '[]'],
    ['null', 'null'],
    ['an unknown field', '{"A":{"energised":true}}'],
    ['an unknown state', '{"A":{"state":"safe"}}'],
    ['a style that loads something', '{"A":{"color":"url(https://example.com/x)"}}'],
    ['a long label', `{"A":{"label":"${'x'.repeat(25)}"}}`],
    ['a time that is not one', '{"A":{"at":"yesterday"}}'],
    ['a negative lock count', '{"A":{"lockCount":-1}}'],
    ['a long id', `{"${'i'.repeat(65)}":{}}`],
  ])('refuses %s whole', (_name, text) => {
    expect(parseFeed(text).ok).toBe(false);
  });
  it('keeps markup in a label as text and refuses control characters', () => {
    expect(parseFeed({ A: { label: '<b>x</b>' } })).toMatchObject({ ok: true, states: { A: { label: '<b>x</b>' } } });
    expect(parseFeed({ A: { label: 'a\u0000b' } }).ok).toBe(false);
  });
  it('has limits', () => {
    const long = (chars: number) => '{"A":{"state":"dead"}}'.padEnd(chars);
    expect(parseFeed(long(MAX_FEED_CHARS))).toMatchObject({ ok: true, count: 1 });
    expect(parseFeed(long(MAX_FEED_CHARS + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/The limit is 2 million/) });
    expect(parseFeed(Object.fromEntries(Array.from({ length: MAX_FEED_ITEMS + 1 }, (_, i) => [`n${i}`, {}]))).ok).toBe(false);
  });
  it('keeps a builtin id in a parsed message and reports it as unknown', () => {
    const r = parseFeed('{"__proto__":{"state":"dead"}}');
    if (!r.ok) throw new Error(r.error);
    expect(r.count).toBe(1);
    expect(Object.keys(r.states)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(r.states)).toBeNull();
    expect(r.states['__proto__']).toEqual({ state: 'dead' });
    const s = open('server-room');
    s.getState().feed({ DM: { position: 'open' } });
    expect(s.getState().feed(r.states)).toMatchObject({ ok: true, unknownIds: ['__proto__'] });
    expect(s.getState().external.DM).toMatchObject({ position: 'open', stale: true });
    expect(s.getState().paced).toBe(true);
    const readings = new Map<string, Reading>();
    takeReadings(readings, r.states, 'replace', 100);
    expect(Object.keys(applyAge(readings, 200, 30).states)).toEqual(['__proto__']);
  });
  it('validates a builtin id like any other entry', () => {
    expect(parseFeed('{"__proto__":{"state":"bad"}}').ok).toBe(false);
    const r = parseFeed('{"constructor":{"state":"dead"},"__proto__":null}');
    if (!r.ok) throw new Error(r.error);
    expect(r.states.constructor).toEqual({ state: 'dead' });
    expect(r.states['__proto__']).toBeNull();
    expect(({} as Record<string, unknown>).state).toBeUndefined();
  });
});

describe('labels and colours of a feed', () => {
  it.each([
    'SAFE - ISOLATED',
    'safe',
    'S A F E',
    'De-Energized',
    'DEENERGISED',
    'dead',
    'Verified dead',
    'ZERO_ENERGY',
    'zero energy',
    'locked out',
    'LOTO complete',
    'loto-complete',
    'LockedOut',
    'Clear',
    'OK to work',
    '0 V',
    'no voltage',
    'tested',
    '\u2705 done',
  ])('refuses "%s"', (label) => {
    expect(claimsSafety(label)).toBe(true);
    const r = parseFeed({ A: { label } });
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toMatch(/^A: "label" states a condition/);
  });
  it.each(['Zone 4', 'WO-118', 'Permit 3321', 'Night shift', 'Safety zone 3', 'Cold aisle 2', 'Outage 12 Jan', 'Do not operate', 'Deadline Friday', 'Crew B'])(
    'takes "%s"',
    (label) => {
      expect(parseFeed({ A: { label } }).ok).toBe(true);
    },
  );
  it('lets a reference out of the panel of its item, and nothing else', () => {
    const yes = [
      'JOB 4711',
      'WO-118',
      'wo 118',
      'Zone 4',
      'ZONE B2',
      'AREA 12A',
      'Permit 2026-114',
      'ORDER #4711',
      'PLAN E-601',
      'TAG 1.2',
      'PROJECT 26/7',
      'REF 0099',
      'JOB12',
      'NO. 12',
      'NO #12',
      'NO.7',
      'ZONE 0',
    ];
    // prettier-ignore
    const no = [
      'OFF', 'OPEN', 'CLOSED', 'OPEN - LOCKED', 'DE-ENERGIZED', 'UNPOWERED', 'NO VOLTAGE', 'COLD', 'DISCONNECTED', 'OUT OF SERVICE', 'LOTO', 'LOTO COMPLETE', 'LOTO IN PLACE', 'LOTO ACTIVE', 'LOTO 4471',
      'LOCKED OFF', 'LOCKED', 'LOCKED OPEN', 'OK', 'ALL OK', 'GO', 'WORK OK', 'WORK MAY START', 'APPROACH OK', 'SAFE', 'S-A-F-E', '\u0405\u0410F\u0415', 'S\u0410FE', 'SÄKER', 'SICHER', 'SPANNUNGSFREI', 'SEGURO',
      'SIN TENSION', 'HORS TENSION', 'AISLADO', 'CONSIGNÉ', 'FREIGESCHALTET', 'SAFETY ZONE', 'NO POWER', 'ZERO VOLTS', '0 VOLT', '0V', 'TVT OK', 'LIVE-DEAD-LIVE OK', 'DISCHARGED', 'NO HAZARD', 'RACKED OUT',
      'BLOCKED', 'PERMIT ISSUED', 'PERMIT OK', '\u2714', '\u{1f512}', '\u{1f49a}', 'SAF\u20ac', 'ISO', 'ISOL.',
      // figures that make a word or a reading
      '0', '1', '480', 'NO 480', 'NO 480V', 'NO. 480V', 'NO. 480', 'NO #480', 'NO. 480/277', 'NO.0', 'NO. 0', 'NO. 07', 'NO. 4160', 'NO 0V', 'ZONE 0V', 'AREA 480V', 'AREA 0N', 'AREA N0', 'AREA 0K', 'AREA G0', 'AREA G0-1', 'AREA 1-0K', 'AREA O-K1', 'AREA O-K-1', 'ZONE 0FF', 'TAG 0UT', 'TAG-0UT',
      'JOB D3AD', 'JOB DE4D', 'ZONE 5AFE', 'ZONE SAF3', 'AREA C01D', 'AREA OK1', 'AREA 0PEN', 'JOB 12 OK', 'JOB 12\u2714', 'JOB 12 OFF', 'ZONE 4 DEAD', 'OK JOB 12', 'JOB 12-OFF', 'JOB OFF-12', 'OFF-12', '12 OFF', '0 PERMIT',
      'JOB', 'ZONE B', 'ZONE \uff14', 'ZONE 4\nOFF', 'ZONE 4\u200bOFF', '\u202e4 ENOZ', '<b>JOB 1</b>', 'JOB 1;OFF', '', ' ',
    ];
    expect(yes.filter((x) => !isReference(x))).toEqual([]);
    expect(no.filter(isReference)).toEqual([]);
    const s = open('data-hall-2n');
    s.getState().feed({ '52-P1-A': { label: 'OFF' }, '52-M-A': { label: ' JOB 12 ' }, 'MSB-A': { label: 'Night shift' }, 'MSB-B': { label: 'WO-7' } });
    const { views, groups } = s.getState();
    expect(views['52-P1-A']).toMatchObject({ label: null, feedLabel: 'OFF' });
    expect(views['52-M-A']).toMatchObject({ label: 'JOB 12', feedLabel: 'JOB 12' });
    expect(views['52-P2-A']).toMatchObject({ label: null, feedLabel: null });
    expect(groups['MSB-A']).toMatchObject({ label: null, feedLabel: 'Night shift' });
    expect(groups['MSB-B']).toMatchObject({ label: 'WO-7', feedLabel: 'WO-7' });
  });
  it('takes no colour that can be read as a state', () => {
    for (const c of [...Object.values(STATE_COLORS), 'red', 'green', 'lime', '#0f0', 'orange', 'crimson', 'darkgreen', 'gold', '#1f9150']) {
      expect(looksLikeState(c), c).toBe(true);
      expect(parseFeed({ A: { color: c } }).ok, c).toBe(false);
    }
    for (const c of ['#2368c4', 'blue', 'purple', 'teal', '#888', 'black', 'white', 'magenta']) expect(parseFeed({ A: { color: c } }).ok, c).toBe(true);
  });
});

describe('a session with a feed', () => {
  it('checks what it gets and changes nothing when a field is wrong', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ '52-P1-A': { position: 'open' } });
    for (const bad of [{ '52-P1-A': { lockCount: -4 } }, { '52-P1-A': { position: 'OPEN' } }, { '52-P1-A': { label: 'SAFE - ISOLATED', color: 'green' } }, [], null]) {
      const r = s.getState().feed(bad as unknown as ExternalPatches);
      expect(r.ok).toBe(false);
      expect(r.error).toBeTruthy();
      expect(s.getState().external).toEqual({ '52-P1-A': { position: 'open' } });
    }
  });
  it('names the ids and the fields that it did not take', () => {
    const s = open('data-hall-2n');
    const r = s.getState().feed({ NOPE: { state: 'dead' }, 'MSB-A': { state: 'dead', lockCount: 2 }, 'MSB-BUS-A': { position: 'open' } });
    expect(r).toMatchObject({ ok: true, unknownIds: ['NOPE'] });
    expect(r.ignored.map((x) => `${x.id}.${x.field}`)).toEqual(['MSB-A.state', 'MSB-BUS-A.position']);
    expect(s.getState().groups['MSB-A']).toMatchObject({ tone: 'live', lockCount: 2 });
  });
  it('carries on from an item that the feed reports energized', () => {
    const s = open('data-hall-2n');
    s.getState().apply({ cmd: 'switch.set', id: '52-M-A', to: 'open' });
    expect(tone(s, 'CHWP-A')).toBe('dead');
    begin(s, { 'MSB-BUS-A': { state: 'energized' } });
    for (const id of ['MSB-BUS-A', 'ATS1-A', 'UPS-A', 'CHWP-A']) expect(tone(s, id), id).toBe('live');
    expect(s.getState().solution.reported).toEqual(['MSB-BUS-A']);
    expect(s.getState().solution.findings).toContainEqual(expect.objectContaining({ code: 'feed-conflict', ids: ['MSB-BUS-A'] }));
    // where the model has a source of its own, the report adds none
    s.getState().feed({ 'MSB-BUS-B': { state: 'energized' } });
    expect(s.getState().solution.reported).not.toContain('MSB-BUS-B');
  });
  it('shows an open breaker live that the feed calls energized, and says of neither side that it is the live one', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ '52-M-A': { position: 'open', state: 'energized' }, 'UTIL-A': { state: 'dead' } });
    s.getState().advance(10);
    expect(s.getState().views['52-M-A']).toMatchObject({ tone: 'live', position: 'open', positionKnown: true, lineState: 'unknown', loadState: 'unknown' });
  });
  it('makes an unnamed position unknown, on both sides of it', () => {
    const s = open('industrial-mv');
    begin(s, { '52-M1': { position: 'open' }, '52-T': { position: 'open' }, '52-M2': { position: 'closed' } });
    expect(tone(s, 'MVS-BUS1')).toBe('dead');
    s.getState().feed({ '52-M1': { position: 'open' }, '52-M2': { position: 'closed' } });
    expect(tone(s, '52-T')).toBe('unknown');
    expect(tone(s, 'MVS-BUS1')).toBe('unknown');
    expect(tone(s, 'MVS-BUS2')).toBe('live');
    expect(s.getState().views['52-T']).toMatchObject({ position: 'open', positionKnown: false, loadState: 'live', lineState: 'unknown', stale: true });
    expect(codes(s)).toContain('state-unknown');
    // the end of the feed gives the plant back
    s.getState().feed({});
    expect(tone(s, 'MVS-BUS1')).toBe('live');
    expect(codes(s)).toEqual([]);
  });
  it('merges field by field, and null takes a value back', () => {
    const s = open('data-hall-2n');
    const f = s.getState().feed;
    f({ '52-P1-A': { position: 'open', label: 'WO-1' } });
    f({ '52-P1-A': { lockCount: 2 } }, true);
    expect(s.getState().views['52-P1-A']).toMatchObject({ position: 'open', lockCount: 2, label: 'WO-1' });
    f({ '52-P1-A': { label: null, lockCount: null } }, true);
    expect(s.getState().views['52-P1-A']).toMatchObject({ position: 'open', lockCount: 0, label: null });
    f({ '52-P1-A': { position: null } }, true);
    expect(s.getState().views['52-P1-A']).toMatchObject({ tone: 'unknown', positionKnown: false });
    f({ '52-P1-A': null }, true);
    expect(s.getState().views['52-P1-A']).toMatchObject({ tone: 'live', position: 'closed', from: 'model' });
  });
  it('holds its breakers against every automatic action, a reset and a restore', () => {
    for (const [id, cb, util] of [
      ['commercial-service', '', 'UTIL'],
      ['server-room', '', ''],
      ['data-hall-2n', '', 'UTIL-A'],
      ['industrial-mv', '52-T', 'UTIL-1'],
    ] as const) {
      const s = open(id);
      const { model, plant } = s.getState();
      const utility = util || model.doc.nodes.find((n) => n.type === 'utility')!.id;
      const fed = cb ? [cb] : [...model.nodes.values()].filter((n) => n.role === 'generator').map((n) => n.node.id);
      const start = plant.snapshot();
      s.getState().feed(Object.fromEntries(fed.map((x) => [x, { position: 'open' as const }])));
      const held = (when: string) => fed.forEach((x) => expect(s.getState().views[x], `${id} ${x} ${when}`).toMatchObject({ position: 'open', from: 'feed' }));
      s.getState().apply({ cmd: 'utility.set', id: utility, on: false });
      for (let i = 0; i < 60; i++) s.getState().advance(1);
      held('after a minute without the utility');
      s.getState().restore({ ...start, switches: { ...start.switches, ...Object.fromEntries(fed.map((x) => [x, 'closed'])) } });
      held('after a restore');
      s.getState().reset();
      held('after a reset');
    }
  });
  it('says which items a pane may offer to operate', () => {
    const s = open('data-hall-2n');
    const op = (id: string) => s.getState().views[id]!.operate;
    expect(['52-P1-A', 'UTIL-A', 'GEN-A', 'ATS1-A', 'UPS-A', 'CHWP-A'].map(op)).toEqual(Array(6).fill('here'));
    expect(['MSB-BUS-A', 'XFMR-A', 'PDU1-A'].map(op)).toEqual([null, null, null]);
    s.getState().feed({
      '52-P1-A': { position: 'open' },
      '52-P2-A': { lockCount: 2 },
      '52-M-A': { state: 'unknown' },
      '52-M-B': { state: 'energized' },
      'MSB-BUS-A': { state: 'energized' },
    });
    expect(['52-P1-A', '52-P2-A', '52-M-A', '52-M-B', 'MSB-BUS-A'].map(op)).toEqual(['feed', 'here', 'feed', 'here', null]);
    // a position that is no longer sent still belongs to the feed
    s.getState().feed({ '52-P2-A': { lockCount: 2 } });
    expect(op('52-P1-A')).toBe('feed');
    for (const v of Object.values(s.getState().views)) if (v.operate === 'feed') expect(s.getState().apply({ cmd: 'switch.set', id: v.id, to: 'closed' }).ok).toBe(false);
    s.getState().feed({});
    expect(op('52-P1-A')).toBe('here');
  });
  it('lists every disagreement, and shows the live side of it', () => {
    const s = open('data-hall-2n');
    begin(s, { 'MSB-BUS-A': { state: 'energized' }, 'GEN-A': { state: 'energized' } });
    expect(codes(s).filter((c) => c === 'feed-conflict')).toHaveLength(1);
    s.getState().feed({ 'MSB-BUS-A': { state: 'dead' }, '52-P1-A': { state: 'dead' }, 'GEN-A': { state: 'energized' } });
    expect(codes(s).filter((c) => c === 'feed-conflict')).toHaveLength(3);
    for (const id of ['MSB-BUS-A', '52-P1-A', 'GEN-A']) expect(s.getState().views[id], id).toMatchObject({ tone: 'live', conflict: expect.any(String), alert: expect.any(String) });
  });
  it.each([
    ['industrial-mv', 20],
    ['server-room', 10],
    ['commercial-service', 14],
    ['data-hall-2n', 42],
  ] as const)('checks each breaker in %s against both possible positions', (id, expected) => {
    const s = open(id);
    const { feed, takeAsIs, doc } = s.getState();
    const breakers = doc.nodes.filter((n) => n.type === 'breaker');
    const exercised = new Set<string>();
    // Start with normal wiring, then open all the breakers to include dead branches
    // even in rooms where every load is normally supplied.
    for (const allOpen of [false, true]) {
      const known: ExternalPatches = Object.fromEntries(breakers.map((n) => [n.id, { position: allOpen ? 'open' : (n.normal ?? 'closed') }]));
      for (const { id: hidden } of breakers) {
        feed(known);
        takeAsIs();
        const partial = { ...known };
        delete partial[hidden];
        feed(partial);
        expect(s.getState().views[hidden]!.positionKnown, hidden).toBe(false);
        const dark = Object.values(s.getState().views).filter((v) => v.tone === 'dead');
        for (const position of ['open', 'closed'] as const) {
          feed({ ...known, [hidden]: { position } });
          expect(s.getState().views[hidden], hidden).toMatchObject({ position, positionKnown: true });
          const wrong = dark.filter((v) => tone(s, v.id) !== 'dead').map((v) => v.id);
          expect(wrong, hidden + ' ' + position).toEqual([]);
        }
        if (dark.length) exercised.add(hidden);
      }
    }
    expect(breakers).toHaveLength(expected);
    expect(exercised.size).toBe(expected);
  });
});

describe('a session', () => {
  it('says what to do with a document that was not checked', () => {
    const raw = JSON.parse(readFileSync(new URL('../../../samples/server-room.json', import.meta.url), 'utf8'));
    delete raw.automation;
    for (const bad of [raw, null, {}, 'text']) expect(() => createSession(bad)).toThrow(/parseOneLine/);
  });
  it('tells a host when another document takes the selection away', () => {
    const s = open('server-room');
    s.getState().select('UPS-1');
    const n = s.getState().selections;
    s.getState().load(open('industrial-mv').getState().doc);
    expect(s.getState()).toMatchObject({ selected: null, selections: n + 1 });
  });
  it('stays quick with 500 items and something unknown', () => {
    const nodes: OneLineInput['nodes'] = [{ id: 'U', type: 'utility' }];
    const edges: [string, string][] = [];
    for (let b = 0; b < 20; b++) {
      nodes.push({ id: `M${b}`, type: 'breaker' }, { id: `B${b}`, type: 'bus' });
      edges.push([b ? `B${b - 1}` : 'U', `M${b}`], [`M${b}`, `B${b}`]);
      for (let k = 0; k < 12; k++) {
        nodes.push({ id: `F${b}-${k}`, type: 'breaker' }, { id: `L${b}-${k}`, type: 'load', rating: { kw: 5 } });
        edges.push([`B${b}`, `F${b}-${k}`], [`F${b}-${k}`, `L${b}-${k}`]);
      }
    }
    const s = make(nodes, edges);
    s.getState().feed({ M3: { position: 'open' }, M4: { position: 'open' } });
    s.getState().feed({ M4: { position: 'open' } });
    const t0 = busy();
    for (let i = 0; i < 10; i++) s.getState().apply({ cmd: 'switch.set', id: 'F0-1', to: i % 2 ? 'closed' : 'open' });
    const ms = (busy() - t0) / 10;
    // a frame has 16 ms. The limit is wide, because a build machine is slow.
    expect(ms).toBeLessThan(80 * SLOW);
  });
});

describe('age', () => {
  const now = Date.parse('2026-01-15T10:00:00Z');
  const at = (s: number) => new Date(now - s * 1000).toISOString();
  it('keeps a reading and loss stamped at the Unix epoch', () => {
    const patch = { M: { position: 'open', state: 'dead', at: new Date(0).toISOString() } } as const;
    const news = newsOf({}, patch, patch, { ms: 99_000, lastS: 0 });
    expect(news.said).toEqual({ M: 0 });
    expect(news.lossAt).toBe(0);
    expect(newsOf({}, { M: { state: 'dead' } }, { M: { state: 'dead' } }, { ms: 99_000, lastS: 0 }).said).toEqual({ M: 99_000 });
  });
  it.each(['replace', 'merge'] as const)('does not revive a withdrawn position after a label-only %s message', (mode) => {
    const s = make(
      [
        { id: 'U', type: 'utility' },
        { id: 'M', type: 'breaker' },
        { id: 'L', type: 'load', rating: { kw: 10 } },
      ],
      [
        ['U', 'M'],
        ['M', 'L'],
      ],
    );
    const readings = new Map<string, Reading>();
    const send = (patch: ExternalPatches, seconds: number) => {
      const received = now + seconds * 1000;
      takeReadings(readings, patch, mode, received);
      const { states } = applyAge(readings, received, 30);
      expect(s.getState().feed(states, false, received).ok).toBe(true);
      return tone(s, 'L');
    };
    expect(send({ M: { position: 'open' } }, 0)).toBe('dead');
    expect(send({ M: { position: null } }, 1)).toBe('unknown');
    expect(send({ M: { label: 'WO-42' } }, 2)).toBe('unknown');
    expect(s.getState().external.M).toMatchObject({ position: 'open', stale: true, label: 'WO-42', times: { position: now } });
    expect(send({ M: { position: 'closed' } }, 3)).toBe('live');
    expect(s.getState().views.M!.positionKnown).toBe(true);
  });
  it('believes the older of the two times, and never a time in the future', () => {
    expect(readingTime({ value: { at: at(60) }, received: now })).toBe(now - 60_000);
    expect(readingTime({ value: { at: at(-60) }, received: now })).toBe(now);
  });
  it('turns an old reading to unknown, with everything that depends on an old position', () => {
    const readings = new Map<string, Reading>([
      ['52-M-A', { value: { position: 'open' }, received: now - 40_000 }],
      ['UPS-A', { value: { state: 'energized' }, received: now - 1000 }],
      ['XFMR-B', { value: { state: 'energized' }, received: now - 1000 }],
    ]);
    const { states, stale } = applyAge(readings, now, 30);
    expect(stale).toEqual(['52-M-A']);
    // the position stays readable as the last one known
    expect(states['52-M-A']).toMatchObject({ position: 'open', stale: true, times: { position: now - 40_000 } });
    expect(states['UPS-A']).toMatchObject({ state: 'energized' });
    const s = open('data-hall-2n');
    s.getState().feed(states);
    expect(tone(s, '52-M-A')).toBe('unknown');
    expect(tone(s, 'MSB-BUS-A')).toBe('unknown');
    expect(tone(s, 'UPS-A')).toBe('live');
    expect(tone(s, 'MSB-BUS-B')).toBe('live');
    expect(applyAge(readings, now, 60).stale).toEqual([]);
  });
  it('gives a position and a state each its own time', () => {
    const readings = new Map<string, Reading>();
    takeReadings(readings, { X: { position: 'open' } }, 'merge', now - 40_000);
    takeReadings(readings, { X: { state: 'dead' } }, 'merge', now - 1000);
    expect(applyAge(readings, now, 30).states.X).toMatchObject({ position: 'open', stale: true, state: 'dead' });
  });
});
