/** Where a feed may come from. What is in it is checked by `parseFeed` of the session package. */

export type FeedKind = 'websocket' | 'sse' | 'poll' | 'paste';

/** What an address looks like. */
export const ADDRESS: Readonly<Record<Exclude<FeedKind, 'paste'>, string>> = {
  websocket: 'wss://example.com/states',
  sse: 'https://example.com/states',
  poll: 'https://example.com/states.json',
};

/** A URL the page may connect to, or the reason why not. */
export function checkFeedUrl(text: string, kind: Exclude<FeedKind, 'paste'>, pageProtocol = 'http:'): { ok: true; url: string } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(text.trim());
  } catch {
    return { ok: false, error: `Write the full address, for example ${ADDRESS[kind]}` };
  }
  const want = kind === 'websocket' ? ['ws:', 'wss:'] : ['http:', 'https:'];
  if (!want.includes(u.protocol)) return { ok: false, error: `The address must start with ${want.map((p) => `${p}//`).join(' or ')}` };
  if (u.username || u.password) return { ok: false, error: 'Leave the user name and password out of the address.' };
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (pageProtocol === 'https:' && (u.protocol === 'http:' || u.protocol === 'ws:') && !local)
    return { ok: false, error: `This page is served over https, so the browser only allows ${kind === 'websocket' ? 'wss://' : 'https://'} here.` };
  return { ok: true, url: u.href };
}
