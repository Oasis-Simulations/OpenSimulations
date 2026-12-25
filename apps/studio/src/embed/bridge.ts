/** The studio's end of the messages: checks who speaks, does what is asked, and reports back. */
import { issuesText, parseOneLine } from '@openline3d/core';
import type { Studio } from '../app/studio';
import { list, nameOf } from '../plant/words';
import type { EmbedParams } from './params';
import { CONFIG_FILE } from './host-config';
import { allItems, audienceOf, changedItems, hears, readMessage, type Audience, type OutMessage, type RawMessage } from './protocol';

/** Report changes at most this often. */
const EVERY_MS = 100;

/** An origin that `postMessage` takes. A page from a file or in a sandbox has none, and can only be reached as "whoever has the frame". */
const reachable = (origin: string): Audience => (/^https?:/.test(origin) ? [origin] : 'any');

export type BridgeParams = Pick<EmbedParams, 'origins' | 'originGiven' | 'src'>;

/** `listed`: the origins that the host of this studio names in its config file. */
export function startBridge(studio: Studio, p: BridgeParams, listed: readonly string[] = [], host: Window = window): () => void {
  const { session, feed } = studio;
  const parent = host.parent;
  if (parent === host) return () => {};
  /** who may speak, for as long as the frame lives */
  const speakers = audienceOf(p, host.location.origin, listed);
  /** who hears about the open one-line. One that the page around us sent belongs to that page */
  let hearers = speakers;
  // not in every browser. It saves messages that would not arrive; the target of each message is what protects
  let around = host.location.ancestorOrigins?.[0];
  if (p.src && around !== undefined && !hears(speakers, around))
    console.info(
      `open-line-3d: this frame shows a one-line from an address and exchanges no messages with ${around}. The host of the studio can list that page in ${CONFIG_FILE}. See docs/EMBED.md.`,
    );
  type Bare<T> = T extends unknown ? Omit<T, 'openline3d'> : never;
  const send = (m: Bare<OutMessage>) => {
    const to = hearers === 'any' ? ['*'] : around === undefined ? hearers : hearers.filter((x) => x === around);
    for (const t of to) parent.postMessage({ openline3d: 1, ...m }, t);
  };

  const ready = () => {
    const { doc, model } = session.getState();
    send({
      type: 'ready',
      document: { id: doc.id, name: doc.name },
      items: [...model.nodes.keys(), ...model.assemblies.keys()],
      procedures: doc.procedures.map((x) => ({ id: x.id, title: x.title })),
    });
    send({ type: 'stateChanged', items: allItems(session.getState()) });
  };

  const act = (m: RawMessage, from: string): string | null => {
    const s = session.getState();
    switch (m.type) {
      case 'load': {
        const r = parseOneLine(m.doc);
        if (!r.ok) return `load: ${issuesText(r.issues, 20)}`;
        const before = hearers;
        // the session tells its followers at once, so this comes first
        hearers = reachable(from);
        try {
          s.load(r.doc);
          s.setSpeed(1);
          studio.ui.setState({ asked: null, scenario: null });
        } catch (e) {
          hearers = before;
          return `load: ${e instanceof Error && e.message ? e.message : 'this one-line cannot run'}`;
        }
        return null;
      }
      case 'feed': {
        const error = feed.take(m.states, 'embed', m.merge ? 'merge' : 'replace');
        if (error) return `feed: ${error}`;
        const { unknownIds, ignored } = feed.store.getState();
        const left = [
          ...(unknownIds.length ? [`${list(unknownIds, 10)} ${unknownIds.length === 1 ? 'is' : 'are'} not in this one-line.`] : []),
          ...(ignored.length
            ? [
                `${list(
                  ignored.map((x) => x.reason),
                  5,
                )}.`,
              ]
            : []),
        ];
        return left.length ? `feed: ${left.join(' ')} Everything else was taken.` : null;
      }
      case 'select':
        if (m.id !== null && !s.model.nodes.has(m.id) && !s.model.assemblies.has(m.id) && !s.model.edges.has(m.id)) return `select: ${m.id} is not in this one-line`;
        s.select(m.id);
        return null;
      case 'startProcedure':
        if (!s.doc.procedures.some((x) => x.id === m.id)) return `startProcedure: ${m.id} is not in this one-line`;
        s.startProcedure(m.id);
        studio.ui.setState({ tab: 'procedure', dock: true });
        return null;
    }
  };

  const onMessage = (e: MessageEvent) => {
    // only the page around us, and only when it may speak
    if (e.source !== parent || !hears(speakers, e.origin)) return;
    if (reachable(e.origin) !== 'any') around = e.origin;
    const r = readMessage(e.data);
    if (r.kind === 'other') return;
    const error = r.kind === 'bad' ? r.error : act(r.message, e.origin);
    if (error) send({ type: 'error', text: error });
  };
  host.addEventListener('message', onMessage);

  let shown = session.getState();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const report = () => {
    timer = undefined;
    const s = session.getState();
    const items = changedItems(shown, s);
    shown = s;
    if (Object.keys(items).length) send({ type: 'stateChanged', items });
  };
  const unsubscribe = session.subscribe((s, before) => {
    if (s.plant !== before.plant) {
      shown = s;
      ready();
      // what was selected belonged to the one-line before
      send({ type: 'selected', id: null, tag: null });
      return;
    }
    if (s.views !== before.views || s.groups !== before.groups) timer ??= setTimeout(report, EVERY_MS);
    if (s.selections !== before.selections) send({ type: 'selected', id: s.selected, tag: s.selected ? nameOf(s.model, s.selected) : null });
  });
  ready();
  return () => {
    host.removeEventListener('message', onMessage);
    clearTimeout(timer);
    unsubscribe();
  };
}
