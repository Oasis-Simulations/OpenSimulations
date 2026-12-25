import { describe, expect, it } from 'vitest';
import type { ExternalPatches } from '@openline3d/core';
import { doc, model, N } from '../../core/tests/helpers';
import { applyAge, createSession, takeReadings, type Reading, type Session } from '../src/index';

/**
 * Words and times: which of two messages is the newer one when a clock is wrong, and what a word is worth that is older
 * than what another item says. Every case goes both ways into the session: message by message, and through a page that
 * keeps the readings and hands them all over once a second.
 */
const small = () =>
  model(
    doc(
      [N('U', 'utility'), N('M', 'breaker'), N('B', 'bus'), N('F', 'breaker'), N('L', 'load', { rating: { kw: 9 } })],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'F'],
        ['F', 'L'],
      ],
    ),
  ).doc;
const T0 = 1_700_000_000_000;
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
/** the second at which it arrives, and what it says */
type Message = [number, ExternalPatches];
type Ask = (s: Session) => string;

const direct = (messages: Message[], asks: number[], ask: Ask) => {
  const s = createSession(small());
  const out: string[] = [];
  let i = 0;
  for (let t = 0; t <= Math.max(...asks) * 10; t++) {
    for (; messages[i] && messages[i]![0] * 10 <= t; i++) s.getState().feed(messages[i]![1], true, T0 + t * 100);
    if (asks.includes(t / 10)) out.push(ask(s));
    s.getState().advance(0.1);
  }
  return out;
};
const page = (messages: Message[], asks: number[], ask: Ask) => {
  const s = createSession(small());
  const readings = new Map<string, Reading>();
  const out: string[] = [];
  let i = 0;
  for (let t = 0; t <= Math.max(...asks) * 10; t++) {
    let news = t % 10 === 0;
    for (; messages[i] && messages[i]![0] * 10 <= t; i++, news = true) takeReadings(readings, messages[i]![1], 'merge', T0 + t * 100);
    if (news) s.getState().feed(applyAge(readings, T0 + t * 100, 30).states, false, T0 + t * 100);
    if (asks.includes(t / 10)) out.push(ask(s));
    s.getState().advance(0.1);
  }
  return out;
};
const ways = [
  ['message by message', direct],
  ['through a page', page],
] as const;
const bus: Ask = (s) => {
  const t = s.getState().solution.nodes.B!.terminals.bus!;
  return !t.live ? 'dead' : t.unknown ? 'unknown' : 'live';
};
const main: Ask = (s) => s.getState().views.M!.position!;
const all = (s: number, m: 'open' | 'closed', more: ExternalPatches = {}): ExternalPatches => ({
  U: { state: 'energized', at: at(s) },
  M: { position: m, at: at(s) },
  F: { position: 'closed', at: at(s) },
  ...more,
});
const each = (n: number, make: (s: number) => ExternalPatches): Message[] => Array.from({ length: n }, (_, k) => [k + 1, make(k + 1)]);

describe.each(ways)('a clock that is wrong, %s', (_, run) => {
  it.each([
    ['open', 'closed', 'live'],
    ['closed', 'open', 'dead'],
  ] as const)('one message from the future says %s: the next one, with the right time, counts', (first, then, shown) => {
    const messages: Message[] = [[0, all(3600, first)], ...each(40, (s) => all(s, then))];
    expect(run(messages, [2, 20, 40], main)).toEqual([then, then, then]);
    expect(run(messages, [20, 40], bus)).toEqual([shown, shown]);
  });
  it('a reading from the future grows old like any other', () => {
    const aged: Ask = (s) => {
      const { position, positionKnown, stale } = s.getState().views.M!;
      return `${position}, ${positionKnown ? 'known' : 'not known'}, ${stale ? 'stale' : 'fresh'}`;
    };
    const fresh = 'closed, known, fresh';
    // a page gives its readings an age; whoever feeds the session message by message says itself when a reading is lost
    const later = run === page ? 'closed, not known, stale' : fresh;
    for (const s of [3600, 0]) expect(run([[0, all(s, 'closed')]], [10, 40], aged), `${s} s`).toEqual([fresh, later]);
  });
  it('a clock that runs behind loses nothing', () => {
    const messages: Message[] = [[0, all(-20, 'closed')], ...each(20, (s) => all(s - 20, s >= 5 ? 'open' : 'closed'))];
    expect(run(messages, [4, 6, 20], main)).toEqual(['closed', 'open', 'open']);
    expect(run(messages, [20], bus)).toEqual(['dead']);
  });
});

describe.each(ways)('a word that is older than the loss, %s', (_, run) => {
  const word = (s: number): ExternalPatches => ({ B: { state: 'energized', at: at(s) } });
  const never = (messages: Message[], asks: number[]) => expect(run(messages, asks, bus)).not.toContain('live');

  it('sent again with its own old time after the breaker opened', () => {
    never(
      [
        [0, all(0, 'closed', word(0))],
        [5, { M: { position: 'open', at: at(5) } }],
        [7, word(0)],
      ],
      [6, 8, 20],
    );
  });
  it('the first word at all, and it comes late', () => {
    never(
      [
        [0, all(0, 'closed')],
        [5, { M: { position: 'open', at: at(5) } }],
        [7, word(2)],
      ],
      [6, 8, 13, 20],
    );
  });
  it('in one message with the newer position, by a sender that reports each item when it changes', () => {
    never([[0, all(0, 'closed', word(0))], ...each(29, (s) => all(s, s >= 5 ? 'open' : 'closed', word(Math.min(s, 2))))], [6, 8, 20, 29]);
  });
  it('in the very first message of the feed', () => {
    never([[6, all(5, 'open', word(2))]], [7, 15, 30]);
  });
  it('and one that is newer than the loss counts', () => {
    const messages: Message[] = [
      [0, all(0, 'closed', word(0))],
      [5, { M: { position: 'open', at: at(5) } }],
      [7, word(7)],
    ];
    expect(run(messages, [8, 20], bus)).toEqual(['live', 'live']);
  });
});

describe('a word that is taken back', () => {
  type Say = 'energized' | 'dead' | 'unknown';
  const twoMains = () =>
    model(
      doc(
        [
          N('U0', 'utility'),
          N('M0', 'breaker'),
          N('B0', 'bus'),
          N('U1', 'utility'),
          N('M1', 'breaker'),
          N('B1', 'bus'),
          N('T', 'breaker', { normal: 'open', role: 'tie' }),
          N('Q', 'load', { rating: { kw: 9 } }),
        ],
        [
          ['U0', 'M0'],
          ['M0', 'B0'],
          ['U1', 'M1'],
          ['M1', 'B1'],
          ['B0', 'T'],
          ['T', 'B1'],
          ['B1', 'Q'],
        ],
        { automation: [{ id: 'mtm', kind: 'main-tie-main', mains: ['M0', 'M1'], tie: 'T', delayS: 2, returnS: 0 }] },
      ),
    ).doc;
  const said = (x: Record<string, Say>): ExternalPatches => Object.fromEntries(Object.entries(x).map(([id, state]) => [id, { state }]));

  it.each([
    ['with "unknown" in between', 2.2],
    ['after a time in which the tie scheme acts', 4],
  ])('%s: nobody knows where the main and the tie stand', (_, seconds) => {
    const s = createSession(twoMains());
    s.getState().feed(said({ U0: 'energized', M1: 'energized', B1: 'energized' }), true);
    s.getState().advance(120);
    s.getState().feed(said({ M1: 'dead', B1: 'dead' }), true);
    if (seconds < 3) s.getState().feed(said({ M1: 'unknown', B1: 'unknown' }), true);
    s.getState().advance(seconds);
    s.getState().feed(said({ M1: 'energized', B1: 'energized' }), true);
    for (const t of [0.1, 10, 600]) {
      s.getState().advance(t);
      expect(s.getState().plant.positionKnown('M1'), `after ${t} s`).toBe(false);
      expect(s.getState().plant.positionKnown('T'), `after ${t} s`).toBe(false);
    }
  });
  it('at once, with no device on the way that could have acted: it was only late', () => {
    const s = createSession(small());
    s.getState().feed(all(0, 'closed', { B: { state: 'energized', at: at(0) } }), true, T0);
    s.getState().advance(60);
    s.getState().feed({ B: { state: 'dead' } }, true, T0 + 60_000);
    s.getState().advance(2);
    s.getState().feed({ B: { state: 'energized' } }, true, T0 + 62_000);
    s.getState().advance(1);
    expect(bus(s)).toBe('live');
    expect(s.getState().plant.state.doubt?.shaken ?? []).toEqual([]);
  });
});
