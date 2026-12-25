/** The live feed of this page: what came in, when, and whether it is still worth believing. */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { applyAge, fitToModel, parseFeed, readingTime, takeReadings, type FeedReport, type Reading, type Session } from '@openline3d/session';
import { openLink, type LinkState } from './connect';
import { checkFeedUrl, type FeedKind } from './parse';

export interface FeedConfig {
  kind: FeedKind;
  url: string;
  everyS: number;
  /** seconds after which a reading turns to unknown */
  staleS: number;
  /** a message holds every item, or only the ones that changed */
  mode: 'replace' | 'merge';
}
export interface FeedState {
  config: FeedConfig;
  /** `idle` when nothing was ever connected */
  link: LinkState | 'idle' | 'pasted' | 'embed';
  detail: string | null;
  error: string | null;
  messages: number;
  /** ms, when the last good message came in */
  last: number | null;
  /** ms, the oldest reading in use */
  oldest: number | null;
  items: number;
  /** ids in the last message that the one-line does not have */
  unknownIds: string[];
  /** fields in the last message that mean nothing for their item, such as a position on a bus */
  ignored: FeedReport['ignored'];
  /** readings that are too old, of the items above */
  stale: number;
  /** items that the feed has sent before and no longer sends; they turn to unknown as they age */
  left: number;
}
export interface Feed {
  store: StoreApi<FeedState>;
  configure(patch: Partial<FeedConfig>): void;
  connect(): void;
  /** take one message; `via` names the way it came in */
  take(input: unknown, via?: 'pasted' | 'embed', mode?: FeedConfig['mode']): string | null;
  /** end the feed and give the plant back to the model */
  stop(): void;
  dispose(): void;
}

const IDLE = { link: 'idle', detail: null, error: null, messages: 0, last: null, oldest: null, items: 0, unknownIds: [], ignored: [], stale: 0, left: 0 } as const satisfies Omit<
  FeedState,
  'config'
>;

export function createFeed(session: Session, now: () => number = Date.now): Feed {
  const store = createStore<FeedState>()(() => ({ config: { kind: 'websocket', url: '', everyS: 5, staleS: 30, mode: 'replace' }, ...IDLE }));
  const readings = new Map<string, Reading>();
  let hangUp: (() => void) | null = null;
  let shown = '';

  /** `always`: a message came in, so the plant hears it even when it says the same as before */
  const publish = (always = false) => {
    if (!readings.size) return;
    const { states, stale } = applyAge(readings, now(), store.getState().config.staleS);
    const text = JSON.stringify(states);
    if (always || text !== shown) {
      shown = text;
      session.getState().feed(states, false, now());
    }
    const old = stale.filter((id) => !readings.get(id)!.left).length;
    if (old !== store.getState().stale) store.setState({ stale: old });
  };
  const timer = setInterval(() => publish(), 1000);
  // another document: readings for the old one mean nothing any more
  const unsubscribe = session.subscribe((s, p) => {
    if (s.model !== p.model) {
      shown = '';
      stop();
    }
  });

  const take: Feed['take'] = (input, via, mode = store.getState().config.mode) => {
    const r = parseFeed(input);
    if (!r.ok) {
      store.setState({ error: r.error });
      return r.error;
    }
    const received = now();
    const { states, unknownIds, ignored } = fitToModel(session.getState().model, r.states);
    takeReadings(readings, states, mode, received);
    // Somebody who pastes or posts an empty message ends the feed. From a connection it may be a
    // fault at the other end, so there the readings only age.
    if (via && mode === 'replace' && !r.count) readings.clear();
    const times = [...readings.values()].map((x) => Math.min(readingTime(x, 'position'), readingTime(x, 'state')));
    store.setState((s) => ({
      error: null,
      messages: s.messages + 1,
      last: received,
      oldest: times.length ? Math.min(...times) : null,
      items: [...readings.values()].filter((x) => !x.left).length,
      left: [...readings.values()].filter((x) => x.left).length,
      unknownIds,
      ignored,
      ...(via ? { link: via, detail: null } : {}),
    }));
    if (readings.size) publish(true);
    else if (shown) {
      shown = '';
      session.getState().feed({});
    }
    return null;
  };

  function stop() {
    hangUp?.();
    hangUp = null;
    readings.clear();
    const had = shown !== '';
    shown = '';
    store.setState({ ...IDLE });
    if (had) session.getState().feed({});
  }

  return {
    store,
    take,
    stop,
    configure: (patch) => {
      store.setState((s) => ({ config: { ...s.config, ...patch }, error: null }));
      publish();
    },
    connect: () => {
      const { config } = store.getState();
      if (config.kind === 'paste') return;
      const url = checkFeedUrl(config.url, config.kind, typeof location === 'undefined' ? 'http:' : location.protocol);
      if (!url.ok) {
        store.setState({ error: url.error });
        return;
      }
      stop();
      hangUp = openLink(
        { kind: config.kind, url: url.url, everyS: config.everyS },
        { onText: (t) => void take(t), onState: (link, detail) => store.setState({ link, detail: detail ?? null }) },
      );
    },
    dispose: () => {
      clearInterval(timer);
      unsubscribe();
      hangUp?.();
    },
  };
}
