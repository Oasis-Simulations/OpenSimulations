import { readdirSync, readFileSync } from 'node:fs';
import { buildModel, parseOneLine, type Model } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import assets from './assets.json';
import { plateOwner, plateText } from './plates';

const samples = new URL('../../../samples/', import.meta.url);
const models = new Map<string, Model>();
for (const file of readdirSync(samples)) {
  if (!file.endsWith('.json')) continue;
  const parsed = parseOneLine(JSON.parse(readFileSync(new URL(file, samples), 'utf8')));
  if (parsed.ok) models.set(parsed.doc.id, buildModel(parsed.doc));
}

/** The printed words of one model file: the JSON part comes first in a GLB. */
function prints(file: string): unknown[][] {
  const bytes = readFileSync(new URL(`../../scene-kit/assets/equipment/${file}.glb`, import.meta.url));
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  return json.nodes.concat(json.materials).flatMap((n: { extras?: { print?: unknown[][] } }) => n.extras?.print ?? []);
}

describe('plates', () => {
  it('gives every example the ratings that its model was made with', () => {
    const wrong = new Set<string>();
    let read = 0;
    for (const asset of assets) {
      const use = asset.uses.find((u) => u[1] === asset.original) as [string, string, string[]] | undefined;
      const model = use && models.get(use[0]);
      if (!model) continue;
      const words = prints(asset.file);
      const ownerOf = plateOwner(words, use[2], asset.original);
      for (const w of words) {
        const id = w[0] === -2 && ownerOf(w);
        const text = id ? plateText(w[1] as string, model, id) : null;
        if (/^[\d.,]+ A$/.test(w[1] as string) && w[0] === -2) expect(text, `${asset.file}: ${w[1]}`).toBeTruthy();
        if (!text) continue;
        read++;
        const values = text.match(/[\d.,]+ ?(?:kVA|MVA|kV|kA|kW|MW|V|A|Hz|PH|% Z)(?= |$)/g) ?? [];
        if (values.some((v) => !(w[1] as string).includes(v))) wrong.add(`${asset.file}: ${w[1]} => ${text}`);
      }
    }
    expect(read).toBeGreaterThan(100);
    expect([...wrong]).toEqual([]);
  });

  it('takes the ratings of another plant from its drawing, and leaves out what the drawing does not say', () => {
    const parsed = parseOneLine({
      schema: 'open-line-3d/1',
      id: 'other',
      name: 'Other plant',
      hz: 50,
      nodes: [
        { id: 'U', type: 'utility', rating: { v: 11000 } },
        { id: 'T', type: 'transformer', rating: { kva: 2000, v: 11000, vSecondary: 400 } },
        { id: 'M', type: 'breaker', rating: { v: 400 } },
        { id: 'P', type: 'panel', name: 'Hall panel', rating: { v: 400, a: 250 } },
      ],
      edges: [
        { from: 'U', to: 'T' },
        { from: 'T', to: 'M' },
        { from: 'M', to: 'P' },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    const model = buildModel(parsed.doc);
    expect(plateText('2500', model, 'T')).toBe('2000');
    expect(plateText('2500 kVA   13.8 kV - 480 V', model, 'T')).toBe('2000 kVA   11 kV - 400 V');
    expect(plateText('5.75% Z   FED FROM UTIL-A', model, 'T')).toBe('FED FROM U');
    expect(plateText('800 A', model, 'M')).toBe('');
    expect(plateText('480 V, 60 Hz', model, 'P')).toBe('400 V, 50 Hz');
    expect(plateText('PANELBOARD  480 V  250 A  35 kA', model, 'P')).toBe('PANELBOARD  400 V  250 A');
    expect(plateText('Rooftop unit 1', model, 'P')).toBeNull();
    expect(plateText('RTU-1', model, 'P')).toBeNull();
  });
});
