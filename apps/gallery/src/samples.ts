/** The sample plants by id, read once, when a page asks for the first one. */
import { parseOneLine, type OneLine } from '@openline3d/core';

const files = import.meta.glob<{ default: unknown }>('../../../samples/*.json', { eager: true });
let read: ReadonlyMap<string, OneLine> | undefined;

export function samples(): ReadonlyMap<string, OneLine> {
  return (read ??= new Map(
    Object.values(files).flatMap((f) => {
      const r = parseOneLine(f.default);
      return r.ok ? [[r.doc.id, r.doc] as const] : [];
    }),
  ));
}

/** The sample that the address names. A name that is wrong is said, so that no picture shows another plant. */
export function sampleNamed(id: string): OneLine | undefined {
  const doc = samples().get(id);
  if (!doc) console.error(`There is no sample called ${id}.`);
  return doc;
}
