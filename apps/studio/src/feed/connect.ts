/** The three ways to listen. Each gives text to `onText` and says how the connection is doing. */
import { MAX_FEED_CHARS } from '@openline3d/session';
import type { FeedKind } from './parse';

export type LinkState = 'connecting' | 'open' | 'retrying' | 'closed';
export interface LinkEvents {
  onText(text: string): void;
  onState(state: LinkState, detail?: string): void;
}
export interface LinkOptions {
  kind: Exclude<FeedKind, 'paste'>;
  url: string;
  /** seconds between two reads when polling */
  everyS: number;
}

const WAIT_S = [1, 2, 5, 10, 30];

/** Start listening. Returns the function that stops it for good. */
export function openLink(o: LinkOptions, ev: LinkEvents): () => void {
  let stopped = false;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let close = () => {};
  const again = (why: string, start: () => void) => {
    if (stopped) return;
    const s = WAIT_S[Math.min(tries++, WAIT_S.length - 1)]!;
    ev.onState('retrying', `${why} Next try in ${s} s.`);
    timer = setTimeout(start, s * 1000);
  };
  /** A browser can refuse an address at once, and the next try would end the same way. */
  const make = <T>(start: () => T): T | null => {
    try {
      return start();
    } catch {
      stopped = true;
      ev.onState('closed', 'The browser refused this address. Correct it and connect again.');
      return null;
    }
  };
  const opened = () => {
    tries = 0;
    ev.onState('open');
  };

  const socket = () => {
    if (stopped) return;
    ev.onState('connecting');
    const ws = make(() => new WebSocket(o.url));
    if (!ws) return;
    close = () => ws.close();
    ws.onopen = opened;
    ws.onmessage = (m) => {
      if (typeof m.data === 'string') ev.onText(m.data);
      else ev.onState('open', 'A binary message was ignored. Send JSON text.');
    };
    ws.onclose = () => again('The connection closed.', socket);
  };

  const events = () => {
    if (stopped) return;
    ev.onState('connecting');
    const es = make(() => new EventSource(o.url));
    if (!es) return;
    close = () => es.close();
    es.onopen = opened;
    es.onmessage = (m) => ev.onText(String(m.data));
    es.onerror = () => {
      es.close();
      again('The server did not answer or closed the stream.', events);
    };
  };

  const poll = async () => {
    if (stopped) return;
    const abort = new AbortController();
    const limit = setTimeout(() => abort.abort(), 15000);
    close = () => abort.abort();
    try {
      const r = await fetch(o.url, { signal: abort.signal, cache: 'no-store', credentials: 'omit', headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`The server answered ${r.status}.`);
      const text = await readLimited(r, MAX_FEED_CHARS);
      if (stopped) return;
      opened();
      ev.onText(text);
      timer = setTimeout(poll, Math.max(1, o.everyS) * 1000);
    } catch (e) {
      const text = e instanceof Error && /^The /.test(e.message) ? e.message : 'No answer. Check the address and that the server allows this page (CORS).';
      again(text, poll);
    } finally {
      clearTimeout(limit);
    }
  };

  if (o.kind === 'websocket') socket();
  else if (o.kind === 'sse') events();
  else void poll();
  return () => {
    stopped = true;
    clearTimeout(timer);
    close();
    ev.onState('closed');
  };
}

/** Read a response as text and give up as soon as it is larger than `max` bytes. */
export async function readLimited(r: Response, max: number): Promise<string> {
  const tooBig = () => new Error(`The answer is larger than ${Math.round(max / 1_000_000)} MB.`);
  if (Number(r.headers.get('content-length') ?? 0) > max) throw tooBig();
  if (!r.body) return '';
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw tooBig();
    }
    text += decoder.decode(value, { stream: true });
  }
}
