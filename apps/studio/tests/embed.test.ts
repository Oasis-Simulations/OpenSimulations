import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStudio } from '../src/app/studio';
import { sampleById } from '../src/doc/samples';
import { startBridge } from '../src/embed/bridge';
import { embedUrl, iframeCode, isEmbed, messagesCode, readEmbedParams } from '../src/embed/params';
import { readHostConfig } from '../src/embed/host-config';
import { audienceOf, hears, parseOrigins, readMessage, type ItemState, type OutMessage } from '../src/embed/protocol';

const doc = sampleById('data-hall-2n')!;

describe('messages', () => {
  it('ignores what is not ours without an error', () => {
    for (const x of [null, 'hi', 4, {}, { type: 'select', id: 'A' }, { source: 'react-devtools' }]) expect(readMessage(x).kind).toBe('other');
  });
  it('names what is wrong with one of ours', () => {
    for (const x of [
      { openline3d: 2, type: 'select', id: 'A' },
      { openline3d: 1, type: 'open' },
      { openline3d: 1, type: 'select' },
      { openline3d: 1, type: 'select', id: 'A', extra: 1 },
    ])
      expect(readMessage(x).kind).toBe('bad');
  });
  it('reads each kind', () => {
    for (const x of [
      { openline3d: 1, type: 'load', doc },
      { openline3d: 1, type: 'feed', states: {}, merge: true },
      { openline3d: 1, type: 'select', id: null },
      { openline3d: 1, type: 'startProcedure', id: 'walk-a' },
    ])
      expect(readMessage(x).kind).toBe('message');
  });
  it('answers a document that JSON cannot hold', () => {
    const ring: Record<string, unknown> = {};
    ring.self = ring;
    for (const bad of [{ size: 1n }, ring]) expect(readMessage({ openline3d: 1, type: 'load', doc: bad })).toEqual({ kind: 'bad', error: expect.stringMatching(/^doc: /) });
  });
});

describe('origins', () => {
  it('keeps web origins only', () => {
    expect(parseOrigins(['https://a.com/path, https://b.com:8443', 'null', 'javascript:x'])).toEqual(['https://a.com', 'https://b.com:8443']);
  });
  const OWN = 'https://studio.org';
  it('a parameter that names nothing valid lets nobody in', () => {
    const sample = (origins: string[], originGiven: boolean) => audienceOf({ src: null, origins, originGiven }, OWN, []);
    expect(hears(sample([], true), 'https://a.com')).toBe(false);
    expect(hears(sample(['https://a.com'], true), 'https://a.com.evil.com')).toBe(false);
    expect(hears(sample([], false), 'https://a.com')).toBe(true);
  });
  it('the address cannot let anybody in to a one-line from an address', () => {
    const at = (origins: string[], originGiven: boolean, listed: string[] = []) => audienceOf({ src: 'https://studio.org/x.json', origins, originGiven }, OWN, listed);
    expect(at([], false)).toEqual([OWN]);
    expect(at(['https://evil.com'], true)).toEqual([]);
    expect(at(['https://evil.com', OWN], true)).toEqual([OWN]);
    expect(at([], false, ['https://a.com'])).toEqual([OWN, 'https://a.com']);
    expect(at(['https://a.com'], true, ['https://a.com', 'https://b.com'])).toEqual(['https://a.com']);
  });
  it('the file of the host names whole origins, and a mistake lets nobody in', () => {
    expect(readHostConfig({ embed: { origins: ['https://a.com', 'http://localhost:8080/page'] } })).toEqual({ origins: ['https://a.com', 'http://localhost:8080'], wrong: null });
    expect(readHostConfig({})).toEqual({ origins: [], wrong: null });
    expect(readHostConfig(null)).toEqual({ origins: [], wrong: null });
    for (const origins of ['https://a.com', { 0: 'https://a.com' }, null]) expect(readHostConfig({ embed: { origins } })).toMatchObject({ origins: [], wrong: expect.any(String) });
    for (const star of ['*', 'https://*.a.com']) {
      const r = readHostConfig({ embed: { origins: [star, 'https://b.com'] } });
      expect(r.origins).toEqual(['https://b.com']);
      expect(r.wrong).toContain(`"${star}"`);
    }
    expect(readHostConfig({ embed: { origins: ['*', 'null', 7, 'https://b.com'] } })).toMatchObject({ origins: ['https://b.com'], wrong: expect.stringContaining('"*"') });
  });
});

describe('the address', () => {
  it('goes there and back', () => {
    const url = new URL(
      embedUrl({
        base: 'https://x.org/studio/?sample=q#h',
        sample: 'industrial-mv',
        src: 'https://y.org/a b.json?x=1&y=2',
        panes: 'room',
        controls: ['room', 'clock'],
        origin: 'https://z.org/some/page',
      }),
    );
    expect(isEmbed(url.searchParams)).toBe(true);
    const p = readEmbedParams(url.searchParams);
    expect(p).toMatchObject({ panes: 'room', src: 'https://y.org/a b.json?x=1&y=2', origins: ['https://z.org'], originGiven: true });
    expect([...p.controls]).toEqual(['room', 'clock']);
    expect([...readEmbedParams(new URLSearchParams('embed=1&controls=none')).controls]).toEqual([]);
    // the word of earlier versions
    expect([...readEmbedParams(new URLSearchParams('embed=1&controls=inspector,clock')).controls]).toEqual(['item', 'clock']);
  });
  it('with a page that is no web address lets nobody listen', () => {
    const at = (origin: string) =>
      readEmbedParams(new URL(embedUrl({ base: 'https://x.org/', sample: 'q', src: '', panes: 'both', controls: ['item', 'room'], origin })).searchParams);
    expect(at('example.com')).toMatchObject({ origins: [], originGiven: true });
    expect(at('')).toMatchObject({ origins: [], originGiven: false });
  });
  it('comes with an example that runs, whatever the id of an item is', () => {
    for (const id of ["O'Brien", '$&', 'a"b\\c']) {
      const sent: unknown[] = [];
      const page = { querySelector: () => ({ contentWindow: { postMessage: (m: unknown) => sent.push(m) } }) };
      new Function('document', 'addEventListener', messagesCode(id, 'https://studio.org'))(page, () => {});
      expect(sent).toEqual([{ openline3d: 1, type: 'select', id }]);
    }
  });
  it('is escaped in the code to copy', () => {
    expect(iframeCode('https://x.org/?a=1&b=2')).toContain('src="https://x.org/?a=1&amp;b=2"');
  });
});

describe('the bridge', () => {
  /** A frame and the page around it, as far as the bridge sees them. */
  function frame(originGiven: boolean, origins: string[] = [], src: string | null = null, listed: string[] = []) {
    const sent: { m: OutMessage; to: string }[] = [];
    const parent = { postMessage: (m: OutMessage, to: string) => sent.push({ m, to }) };
    let hear: (e: unknown) => void = () => {};
    const host = { parent, location: { origin: 'https://studio.org' }, addEventListener: (_: string, f: typeof hear) => (hear = f), removeEventListener: () => {} };
    const studio = createStudio(doc, true);
    const stop = startBridge(studio, { origins, originGiven, src }, listed, host as unknown as Window);
    const say = (data: unknown, origin = 'https://a.com', source: unknown = parent) => hear({ data, origin, source });
    return { sent, say, studio, stop: () => (stop(), studio.feed.dispose()) };
  }
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('says ready, selects, feeds and reports', () => {
    const f = frame(false);
    expect(f.sent[0]!.m).toMatchObject({ type: 'ready', document: { id: 'data-hall-2n' } });
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'select', id: '52-M-A' });
    expect(f.sent.pop()!.m).toEqual({ openline3d: 1, type: 'selected', id: '52-M-A', tag: '52-M-A' });
    f.say({ openline3d: 1, type: 'feed', states: { '52-M-A': { position: 'open' } } });
    vi.advanceTimersByTime(200);
    const m = f.sent.pop()!.m;
    expect(m.type === 'stateChanged' && m.items['52-M-A']).toMatchObject({ position: 'open', from: 'feed' });
    expect(m.type === 'stateChanged' && m.items['XFMR-B']).toBeUndefined();
    f.stop();
  });
  it('answers a wrong message with an error and changes nothing', () => {
    const f = frame(false);
    f.sent.length = 0;
    for (const x of [
      { openline3d: 1, type: 'select', id: 'NOPE' },
      { openline3d: 1, type: 'load', doc: { name: 'x' } },
      { openline3d: 1, type: 'feed', states: { A: { state: 'safe' } } },
      { openline3d: 1, type: 'startProcedure', id: 'NOPE' },
    ]) {
      f.say(x);
      expect(f.sent.pop()!.m.type).toBe('error');
    }
    expect(f.studio.session.getState().doc.id).toBe('data-hall-2n');
    f.stop();
  });
  it('loads another document and says ready again', () => {
    const f = frame(false);
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'load', doc: sampleById('industrial-mv') });
    expect(f.sent.find((s) => s.m.type === 'ready')!.m).toMatchObject({ document: { id: 'industrial-mv' } });
    f.stop();
  });
  it('a one-line from an address stays with the origin of the studio, whatever the address of the frame says', () => {
    for (const f of [frame(false, [], 'https://studio.org/private.json'), frame(true, ['https://a.com'], 'https://studio.org/private.json')]) {
      f.studio.session.getState().select('52-M-A');
      f.studio.session.getState().apply({ cmd: 'switch.set', id: '52-M-A', to: 'open' });
      f.say({ openline3d: 1, type: 'select', id: 'UPS-A' });
      f.say({ openline3d: 1, type: 'load', doc: sampleById('industrial-mv') });
      vi.advanceTimersByTime(500);
      expect(f.sent.filter((s) => s.to !== 'https://studio.org')).toEqual([]);
      expect(f.studio.session.getState()).toMatchObject({ selected: '52-M-A', doc: { id: 'data-hall-2n' } });
      f.stop();
    }
  });
  it('a page that the host of the studio lists hears it, and no other', () => {
    const f = frame(true, ['https://a.com'], 'https://studio.org/private.json', ['https://a.com', 'https://b.com']);
    expect(f.sent.length).toBeGreaterThan(0);
    expect(new Set(f.sent.map((s) => s.to))).toEqual(new Set(['https://a.com']));
    f.say({ openline3d: 1, type: 'select', id: 'UPS-A' }, 'https://b.com');
    expect(f.studio.session.getState().selected).toBeNull();
    f.say({ openline3d: 1, type: 'select', id: 'UPS-A' });
    expect(f.studio.session.getState().selected).toBe('UPS-A');
    f.stop();
  });
  it('a one-line that a page sends belongs to that page: the answers go there and nowhere else', () => {
    const f = frame(false);
    expect(new Set(f.sent.map((s) => s.to))).toEqual(new Set(['*']));
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'load', doc: sampleById('industrial-mv') });
    f.say({ openline3d: 1, type: 'select', id: 'NOPE' });
    expect(f.sent.length).toBeGreaterThan(2);
    expect(new Set(f.sent.map((s) => s.to))).toEqual(new Set(['https://a.com']));
    f.stop();
  });
  it('names the ids of a feed that it does not know, and takes the rest', () => {
    const f = frame(false);
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'feed', states: { NOPE: { position: 'open' }, '52-M-A': { position: 'open' } } });
    const error = f.sent.find((s) => s.m.type === 'error')!.m;
    expect(error.type === 'error' && error.text).toContain('NOPE');
    expect(f.studio.session.getState().views['52-M-A']!.position).toBe('open');
    f.stop();
  });
  it('reports lineups with their own locks', () => {
    const f = frame(false);
    const first = f.sent.find((s) => s.m.type === 'stateChanged')!.m;
    expect(first.type === 'stateChanged' && first.items['MSB-A']).toMatchObject({ tone: 'live', position: null, lockCount: 0 });
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'feed', states: { 'MSB-A': { lockCount: 2 } } });
    vi.advanceTimersByTime(200);
    const m = f.sent.find((s) => s.m.type === 'stateChanged')?.m;
    expect(m?.type === 'stateChanged' && m.items['MSB-A']).toMatchObject({ lockCount: 2 });
    f.stop();
  });
  it('never says dead for what nobody knows, also to a host that reads only true and false', () => {
    const f = frame(false);
    const now = (): Record<string, ItemState> => {
      vi.advanceTimersByTime(200);
      return Object.assign({}, ...f.sent.flatMap((s) => (s.m.type === 'stateChanged' ? [s.m.items] : [])));
    };
    // both ways into the board can be open or closed
    f.say({ openline3d: 1, type: 'feed', merge: true, states: { '52-M-A': { position: 'open' } } });
    f.say({ openline3d: 1, type: 'feed', merge: true, states: { '52-M-A': { position: null } } });
    const items = now();
    expect(items['52-M-A']).toMatchObject({ position: 'unknown', tone: 'unknown' });
    expect(items['MSB-A']).toMatchObject({ lineState: 'live', line: true });
    const s = f.studio.session.getState();
    let unknown = 0;
    for (const [id, x] of Object.entries(items)) {
      const tone = (s.views[id] ?? s.groups[id])!.tone;
      expect(x.tone).toBe(tone);
      if (tone !== 'unknown') continue;
      unknown++;
      expect([id, x.line, x.load, x.lineState === 'dead' || x.loadState === 'dead']).toEqual([id, true, true, false]);
    }
    expect(unknown).toBeGreaterThan(2);
    f.stop();
  });
  it('a lineup with nothing known in it is unknown, not dead', () => {
    const f = frame(false);
    const ids = ['UTIL-A', 'XFMR-A', '52-M-A', 'MSB-A', 'GSB-A', 'GEN-A'].filter((id) => f.studio.session.getState().views[id]);
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'feed', states: Object.fromEntries(Object.keys(f.studio.session.getState().views).map((id) => [id, { state: 'unknown' }])) });
    vi.advanceTimersByTime(200);
    const m = f.sent.findLast((s) => s.m.type === 'stateChanged')!.m;
    if (m.type !== 'stateChanged') throw new Error('no state');
    for (const id of [...ids, 'MSB-A', 'MDP-A']) if (m.items[id]) expect([id, m.items[id]!.tone, m.items[id]!.line]).toEqual([id, 'unknown', true]);
    expect(m.items['MSB-A']).toMatchObject({ tone: 'unknown', lineState: 'unknown', loadState: 'unknown', line: true, load: true });
    f.stop();
  });
  it('says that nothing is selected after a load', () => {
    const f = frame(false);
    f.say({ openline3d: 1, type: 'select', id: '52-M-A' });
    f.sent.length = 0;
    f.say({ openline3d: 1, type: 'load', doc: sampleById('industrial-mv') });
    expect(f.sent.filter((s) => s.m.type === 'selected').map((s) => s.m)).toEqual([{ openline3d: 1, type: 'selected', id: null, tag: null }]);
    f.stop();
  });
  it('listens only to its parent and the named origin, and answers only there', () => {
    const f = frame(true, ['https://a.com']);
    expect(new Set(f.sent.map((s) => s.to))).toEqual(new Set(['https://a.com']));
    f.say({ openline3d: 1, type: 'select', id: '52-M-A' }, 'https://b.com');
    f.say({ openline3d: 1, type: 'select', id: '52-M-A' }, 'https://a.com', {});
    expect(f.studio.session.getState().selected).toBeNull();
    f.say({ openline3d: 1, type: 'select', id: '52-M-A' });
    expect(f.studio.session.getState().selected).toBe('52-M-A');
    f.stop();
  });
});
