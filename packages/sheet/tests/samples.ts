import { readFileSync } from 'node:fs';
import { parseOneLine, type OneLine } from '@openline3d/core';

export const load = (name: string): OneLine => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(r.issues[0]!.text);
  return r.doc;
};
