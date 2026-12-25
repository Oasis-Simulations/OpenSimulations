import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openLink } from '../src/feed/connect';

/** The feed only listens. Anything that could carry a command to the other side fails this test. */
describe('a connection to a live feed', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const said: string[] = [];
  const events = { onText: (t: string) => void said.push(t), onState: () => {} };

  it('never sends on a socket', () => {
    const send = vi.fn();
    const made: FakeSocket[] = [];
    class FakeSocket {
      onopen?: () => void;
      onmessage?: (m: { data: string }) => void;
      onclose?: () => void;
      send = send;
      close = vi.fn();
      constructor(readonly url: string) {
        made.push(this);
      }
    }
    vi.stubGlobal('WebSocket', FakeSocket);
    const stop = openLink({ kind: 'websocket', url: 'wss://example.com/x', everyS: 5 }, events);
    made[0]!.onopen!();
    made[0]!.onmessage!({ data: '{"a":{}}' });
    expect(said).toEqual(['{"a":{}}']);
    made[0]!.onclose!();
    vi.advanceTimersByTime(1000);
    expect(made).toHaveLength(2);
    stop();
    expect(send).not.toHaveBeenCalled();
  });
  it('says so when the browser refuses the address at once, and does not try again', () => {
    const made = vi.fn();
    vi.stubGlobal(
      'WebSocket',
      class {
        constructor() {
          made();
          throw new SyntaxError('no');
        }
      },
    );
    const states: unknown[] = [];
    openLink({ kind: 'websocket', url: 'wss://example.com/x', everyS: 5 }, { onText: () => {}, onState: (...x) => void states.push(x) });
    vi.advanceTimersByTime(60_000);
    expect(made).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toEqual(['closed', expect.stringContaining('refused this address')]);
  });
  it('reads with GET, without a body and without cookies', async () => {
    const get = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', get);
    const stop = openLink({ kind: 'poll', url: 'https://example.com/x', everyS: 5 }, events);
    await vi.advanceTimersByTimeAsync(5100);
    stop();
    expect(get.mock.calls.length).toBeGreaterThan(1);
    for (const [, init] of get.mock.calls) {
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init).not.toHaveProperty('body');
      expect(init?.credentials).toBe('omit');
    }
  });
});
