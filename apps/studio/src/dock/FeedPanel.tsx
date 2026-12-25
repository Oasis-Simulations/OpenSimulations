import { useEffect, useId, useRef, useState } from 'react';
import { useFeed, useStudio } from '../app/studio';
import type { FeedState } from '../feed/store';
import { EXAMPLE_S, exampleFeed, feedText } from '../feed/example';
import { ADDRESS, LIMITS_S } from '../feed/parse';
import { Waiting } from '../inspector/Battery';
import { ageText } from '../plant/words';
import { Button, Choice } from '../ui/Button';

const LINK: Record<FeedState['link'], string> = {
  idle: 'Not connected',
  connecting: 'Connecting',
  open: 'Connected',
  retrying: 'Connection lost',
  closed: 'Closed',
  pasted: 'Pasted by hand',
  embed: 'From the page around this one',
};

/** One line for the status bar, or nothing when there is no feed. */
export function feedLine(f: FeedState): { text: string; level: 'ok' | 'stale' | 'bad' } | null {
  if (f.link === 'idle') return null;
  if (f.stale > 0) return { text: `${f.stale} of ${f.items} readings are too old`, level: 'stale' };
  if (f.link === 'retrying') return { text: 'connection lost', level: 'bad' };
  if (f.link === 'connecting') return { text: 'connecting', level: 'stale' };
  return { text: `${f.items} ${f.items === 1 ? 'item' : 'items'}`, level: 'ok' };
}

function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

const EXAMPLE = `{
  "52-M-A": { "position": "closed", "at": "2026-01-15T09:30:00Z" },
  "SWGR-A-BUS": { "state": "energized" }
}`;

export function FeedPanel() {
  const { feed, session } = useStudio();
  const f = useFeed((s) => s);
  const { config } = f;
  const [paste, setPaste] = useState('');
  const now = useNow(f.link !== 'idle');
  const url = useId();
  const on = f.link !== 'idle' && f.link !== 'closed';
  const wrong = useRef<HTMLParagraphElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const has = f.link !== 'idle' && f.items > 0;
  // what the first message brings stands above the button that was pressed
  useEffect(() => {
    if (has) top.current?.firstElementChild?.scrollIntoView({ block: 'nearest' });
  }, [has]);
  // under a text that was pasted, the reason why it was refused would be out of sight
  useEffect(() => {
    wrong.current?.scrollIntoView({ block: 'nearest' });
  }, [f.error]);
  const sample = () => {
    setPaste(feedText(exampleFeed(session.getState())));
    feed.configure({ staleS: EXAMPLE_S });
  };
  return (
    <div className="panel feed" ref={top}>
      {has && <Waiting />}
      <p className="quiet">
        Show states from another system in place of the model's own. Send JSON with one entry for each item id. This page only reads; it never writes to the other system.
      </p>
      <Choice
        label="Kind of feed"
        value={config.kind}
        disabled={on && f.link !== 'pasted'}
        options={[
          { value: 'websocket', text: 'WebSocket' },
          { value: 'sse', text: 'Events', title: 'Server-sent events' },
          { value: 'poll', text: 'Poll a URL' },
          { value: 'paste', text: 'Paste' },
        ]}
        onChange={(kind) => feed.configure({ kind })}
      />
      {config.kind === 'paste' ? (
        <div className="field">
          <label htmlFor={url}>States as JSON</label>
          <textarea id={url} rows={5} spellCheck={false} value={paste} placeholder={EXAMPLE} onChange={(e) => setPaste(e.target.value)} />
          <div className="line">
            <Button kind="solid" disabled={!paste.trim()} onClick={() => feed.take(paste, 'pasted')}>
              Show these states
            </Button>
            <Button kind="link" onClick={sample}>
              Fill in an example
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            if (on) feed.stop();
            else feed.connect();
          }}
        >
          <label htmlFor={url}>Address</label>
          <div className="line">
            <input
              id={url}
              type="url"
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
              disabled={on}
              value={config.url}
              placeholder={ADDRESS[config.kind]}
              onChange={(e) => feed.configure({ url: e.target.value })}
            />
            <Button type="submit" kind="solid">
              {on ? 'Disconnect' : 'Connect'}
            </Button>
          </div>
        </form>
      )}
      {f.error && (
        <p className="refusal" role="alert" ref={wrong}>
          {f.error}
        </p>
      )}
      {f.link !== 'idle' && (
        <dl className="rows" aria-live="off">
          <div className="row">
            <dt>Connection</dt>
            <dd>
              {LINK[f.link]}
              {f.detail && `. ${f.detail}`}
            </dd>
          </div>
          <div className="row">
            <dt>Last message</dt>
            <dd className="num">{f.last === null ? 'none yet' : ageText((now - f.last) / 1000)}</dd>
          </div>
          <div className="row">
            <dt>Items</dt>
            <dd className="num">
              {f.items}
              {f.stale > 0 && <b className="stale"> {f.stale} too old, shown as unknown</b>}
            </dd>
          </div>
          {f.left > 0 && (
            <div className="row">
              <dt>No longer sent</dt>
              <dd className="num">
                {f.left}, unknown after {config.staleS} s
              </dd>
            </div>
          )}
          {f.unknownIds.length > 0 && (
            <div className="row">
              <dt>Not in this one-line</dt>
              <dd className="num">
                {f.unknownIds.slice(0, 5).join(', ')}
                {f.unknownIds.length > 5 && ` and ${f.unknownIds.length - 5} more`}
              </dd>
            </div>
          )}
        </dl>
      )}
      {f.ignored.length > 0 && (
        <p className="refusal">
          {f.ignored[0]!.reason}. {f.ignored.length > 1 ? `${f.ignored.length} values were left out.` : 'This value was left out.'}
        </p>
      )}
      <div className="line wrap">
        {config.kind === 'poll' && (
          <label className="small-field">
            Read every
            <input
              type="number"
              min={LIMITS_S.everyS[0]}
              max={LIMITS_S.everyS[1]}
              value={config.everyS}
              disabled={on}
              onChange={(e) => feed.configure({ everyS: Number(e.target.value) })}
            />
            s
          </label>
        )}
        <label className="small-field">
          Too old after
          <input type="number" min={LIMITS_S.staleS[0]} max={LIMITS_S.staleS[1]} value={config.staleS} onChange={(e) => feed.configure({ staleS: Number(e.target.value) })} />s
        </label>
        <label className="small-field">
          <input type="checkbox" checked={config.mode === 'merge'} onChange={(e) => feed.configure({ mode: e.target.checked ? 'merge' : 'replace' })} />
          Messages hold only what changed
        </label>
      </div>
      {f.link === 'pasted' && (
        <Button kind="line" onClick={() => feed.stop()}>
          Remove these states
        </Button>
      )}
    </div>
  );
}
