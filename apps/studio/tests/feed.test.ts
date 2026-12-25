import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSession, type Session } from '@openline3d/session';
import { sampleById, SAMPLES } from '../src/doc/samples';
import { exampleFeed, feedText } from '../src/feed/example';
import { ADDRESS, checkFeedUrl } from '../src/feed/parse';
import { createFeed } from '../src/feed/store';
import { waitText } from '../src/inspector/settle';

const doc = sampleById('data-hall-2n')!;

describe('checkFeedUrl', () => {
  it.each([
    ['ws://localhost:8080/x', 'websocket', 'https:', true],
    ['ws://plant.example.com/x', 'websocket', 'https:', false],
    ['wss://plant.example.com/x', 'websocket', 'https:', true],
    ['https://example.com/x', 'websocket', 'https:', false],
    ['http://example.com/x', 'poll', 'http:', true],
    ['http://example.com/x', 'poll', 'https:', false],
    ['javascript:alert(1)', 'poll', 'http:', false],
    ['file:///etc/passwd', 'sse', 'http:', false],
    ['data:application/json,{}', 'poll', 'http:', false],
    ['https://user:pass@example.com/', 'poll', 'https:', false],
    ['example.com', 'poll', 'https:', false],
    ['wss://example.com/states#room', 'websocket', 'https:', false],
    ['https://example.com/states#room', 'poll', 'https:', true],
  ] as const)('%s as %s on a %s page: %s', (url, kind, page, ok) => {
    expect(checkFeedUrl(url, kind, page).ok).toBe(ok);
  });
});

describe('the feed of a session', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-01-15T10:00:00Z') }));
  afterEach(() => void vi.useRealTimers());
  it('keeps its times inside what the fields allow', () => {
    const feed = createFeed(createSession(doc));
    const at = (everyS: number, staleS: number) => (feed.configure({ everyS, staleS }), feed.store.getState().config);
    expect(at(3601, 86_401)).toMatchObject({ everyS: 3600, staleS: 86_400 });
    expect(at(0, NaN)).toMatchObject({ everyS: 1, staleS: 1 });
    expect(at(7, 45)).toMatchObject({ everyS: 7, staleS: 45 });
    feed.dispose();
  });
  it('shows states, lets them age, and gives the plant back', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    expect(feed.take('{"52-M-A":{"position":"open"},"NOT-HERE":{"state":"dead"}}', 'pasted')).toBeNull();
    expect(session.getState().views['52-M-A']).toMatchObject({ position: 'open', from: 'feed' });
    expect(session.getState().views['MSB-BUS-A']!.tone).toBe('dead');
    expect(feed.store.getState()).toMatchObject({ items: 1, unknownIds: ['NOT-HERE'], stale: 0 });

    vi.advanceTimersByTime(32_000);
    expect(session.getState().views['52-M-A']!.tone).toBe('unknown');
    expect(session.getState().views['MSB-BUS-A']!.tone).toBe('unknown');
    expect(feed.store.getState().stale).toBe(1);

    feed.stop();
    expect(session.getState().views['52-M-A']!.from).toBe('model');
    expect(session.getState().views['52-M-A']!.position).toBe('closed');
    expect(session.getState().views['MSB-BUS-A']!.tone).toBe('live');
    expect(session.getState().apply({ cmd: 'switch.set', id: '52-M-A', to: 'open' }).ok).toBe(true);
    feed.dispose();
  });
  it('merges or replaces', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    feed.take({ 'XFMR-A': { state: 'energized' } });
    feed.take({ 'XFMR-B': { state: 'energized' } }, undefined, 'merge');
    expect(feed.store.getState().items).toBe(2);
    feed.take({ 'XFMR-B': { state: 'energized' } });
    expect(feed.store.getState().items).toBe(1);
    expect(feed.take({ 'XFMR-B': { state: 'fine' } })).toMatch(/state/);
    expect(feed.store.getState().items).toBe(1);
    feed.dispose();
  });
  it('keeps the position of a message that only brings a lock count', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    feed.take({ '52-P1-A': { position: 'open' } }, undefined, 'merge');
    feed.take({ '52-P1-A': { lockCount: 2 } }, undefined, 'merge');
    expect(session.getState().views['52-P1-A']).toMatchObject({ position: 'open', from: 'feed', lockCount: 2 });
    // the lock count is new, the position is not
    vi.advanceTimersByTime(20_000);
    feed.take({ '52-P1-A': { lockCount: 3 } }, undefined, 'merge');
    vi.advanceTimersByTime(15_000);
    expect(session.getState().views['52-P1-A']).toMatchObject({ tone: 'unknown', positionKnown: false, lockCount: 3 });
    feed.dispose();
  });
  it('lets an item that is no longer sent turn to unknown, and never back to the model', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    feed.take({ '52-M-A': { position: 'open' }, 'XFMR-B': { state: 'energized' } });
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(10_000);
      feed.take({ 'XFMR-B': { state: 'energized' } });
    }
    expect(session.getState().views['52-M-A']).toMatchObject({ tone: 'unknown', positionKnown: false });
    expect(session.getState().views['MSB-BUS-A']!.tone).toBe('unknown');
    expect(feed.store.getState()).toMatchObject({ items: 1, left: 1, stale: 0 });
    feed.dispose();
  });
  it('hears the same message again after something else has changed the plant', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    const before = session.getState().plant.snapshot();
    feed.take({ '52-P1-A': { position: 'open' } });
    session.getState().restore(before);
    expect(session.getState().views['52-P1-A']).toMatchObject({ position: 'open', from: 'feed' });
    session.getState().feed({});
    feed.take({ '52-P1-A': { position: 'open' } });
    expect(session.getState().views['52-P1-A']).toMatchObject({ position: 'open', from: 'feed' });
    feed.dispose();
  });
  it('ends on an empty message that a person sends, and not on one from a connection', () => {
    const session = createSession(doc);
    const feed = createFeed(session);
    feed.take({ '52-P1-A': { position: 'open' } });
    feed.take({});
    expect(session.getState().views['52-P1-A']!.from).toBe('feed');
    feed.take({}, 'pasted');
    expect(session.getState().views['52-P1-A']).toMatchObject({ position: 'closed', from: 'model' });
    feed.dispose();
  });
  it('reports what it could not use', () => {
    const feed = createFeed(createSession(doc));
    feed.take({ 'MSB-BUS-A': { position: 'open' }, 'MSB-A': { state: 'dead', lockCount: 1 } });
    expect(feed.store.getState().ignored.map((x) => [x.id, x.field])).toEqual([
      ['MSB-BUS-A', 'position'],
      ['MSB-A', 'state'],
    ]);
    feed.dispose();
  });
});

describe('the start of a feed', () => {
  const unknown = (s: Session) => Object.values(s.getState().views).filter((v) => v.tone === 'unknown');
  /** only the positions, as a simple gateway would send them */
  const positions = (s: Session) => Object.fromEntries(Object.entries(exampleFeed(s.getState())).filter(([, x]) => x?.position));

  it.each(SAMPLES.map((d) => [d.id, d] as const))('%s: says how long the devices are in doubt, and keeps the word', (_, d) => {
    const s = createSession(d);
    expect(waitText(s.getState())).toBeNull();
    s.getState().feed(positions(s));
    expect(s.getState().paced).toBe(true);
    const n = unknown(s).length;
    expect(waitText(s.getState())!.join(' ')).toMatch(/before the feed began/);
    const limit = Math.max(10, Math.ceil(s.getState().plant.waits()!.seconds! / 10) * 10);
    expect(waitText(s.getState())!.join(' ')).toContain(`${limit} seconds at most`);
    if (n) expect(waitText(s.getState())!.join(' ')).toContain(`${n} items show as unknown`);
    s.getState().advance(limit);
    expect(unknown(s).map((v) => v.id)).toEqual([]);
    expect(waitText(s.getState())?.join(' ') ?? '').not.toMatch(/seconds at most/);
    s.getState().takeAsIs();
    expect(waitText(s.getState())).toBeNull();
  });
  it.each(SAMPLES.map((d) => [d.id, d] as const))('%s: the example of the dialog is certain at once, up to a generator that may still run', (_, d) => {
    const s = createSession(d);
    const { model } = s.getState();
    const feed = createFeed(s);
    expect(feed.take(feedText(exampleFeed(s.getState())), 'pasted')).toBeNull();
    expect(feed.store.getState()).toMatchObject({ ignored: [], unknownIds: [] });
    const { views, solution } = s.getState();
    expect(Object.values(views).filter((v) => v.conflict)).toEqual([]);
    expect(solution.findings.filter((f) => f.severity === 'critical')).toEqual([]);
    // everything that was live is live. What waits stands between a generator and its transfer switches
    const fresh = createSession(d).getState().views;
    const behind = new Set([...model.nodes.values()].flatMap((n) => (n.node.type === 'generator' ? [n.node.id] : [])));
    for (const id of behind) for (const e of model.outgoing.get(id)!) if (model.nodes.get(e.to)!.node.type !== 'ats') behind.add(e.to);
    for (const [id, v] of Object.entries(views)) if (v.tone !== fresh[id]!.tone) expect(behind, `${id} ${v.tone}`).toContain(id);
    feed.dispose();
  });
  it('a reading that is missing holds the devices up: the time counts from when it is back', () => {
    const s = createSession(doc);
    s.getState().feed(positions(s));
    s.getState().feed({ 'BCB-A': { position: 'closed', stale: true } }, true);
    expect(waitText(s.getState())!.join(' ')).toMatch(/90 seconds at most, counted from when no reading is missing any more/);
  });
  it('an address that is no address gets an example of its own kind', () => {
    expect(checkFeedUrl('', 'websocket')).toEqual({ ok: false, error: 'Write the full address, for example wss://example.com/states' });
    expect(checkFeedUrl('states', 'poll')).toMatchObject({ error: expect.stringContaining('https://') });
    for (const kind of ['websocket', 'sse', 'poll'] as const) expect(checkFeedUrl(ADDRESS[kind], kind, 'https:').ok).toBe(true);
  });
});
