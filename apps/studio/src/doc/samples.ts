import { parseOneLine, type OneLine } from '@openline3d/core';
import dataHall from '../../../../samples/data-hall-2n.json';
import commercial from '../../../../samples/commercial-service.json';
import industrial from '../../../../samples/industrial-mv.json';
import serverRoom from '../../../../samples/server-room.json';

export const DEFAULT_SAMPLE = 'data-hall-2n';

/** Samples that also come as a building model, so the match can be tried without a file of your own. */
export const SAMPLE_MODELS: Readonly<Record<string, string>> = {
  'data-hall-2n': 'data-hall-2n.ifc',
  'commercial-service': 'commercial-service.ifc',
  'server-room': 'server-room.ifc',
};

export const SAMPLES: readonly OneLine[] = [dataHall, commercial, industrial, serverRoom].map((x) => {
  const r = parseOneLine(x);
  if (!r.ok) throw new Error(r.issues[0]!.text);
  return r.doc;
});

export const sampleById = (id: string | null): OneLine | undefined => SAMPLES.find((d) => d.id === id);

const TEXTS = new Map(SAMPLES.map((d) => [JSON.stringify(d), d]));
/** The sample that a document is, also when it came back from a file. A changed copy is no sample any more. */
export const sampleLike = (doc: OneLine): OneLine | undefined => (SAMPLES.includes(doc) ? doc : TEXTS.get(JSON.stringify(doc)));
