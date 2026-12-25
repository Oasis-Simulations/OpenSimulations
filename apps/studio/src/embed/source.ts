import { issuesText, parseOneLine, type OneLine } from '@openline3d/core';
import { readLimited } from '../feed/connect';

const MAX = 10_000_000;

/** Fetch a document for an embed. Throws an error with words for the person in front of it. */
export async function fetchDocument(src: string, base: string): Promise<OneLine> {
  let url: URL;
  try {
    url = new URL(src, base);
  } catch {
    throw new Error(`"${src.slice(0, 200)}" is not an address.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('The address of the one-line must start with https:// or http://');
  let text: string;
  try {
    const r = await fetch(url, { credentials: 'omit', headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`The server answered ${r.status} for ${url.href}`);
    text = await readLimited(r, MAX);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('The ')) throw e;
    throw new Error(`No answer from ${url.host}. The server must allow this page to read the file (CORS).`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('The file is not JSON.');
  }
  const r = parseOneLine(value);
  if (!r.ok) throw new Error(`The file is not a one-line. ${issuesText(r.issues)}`);
  return r.doc;
}
