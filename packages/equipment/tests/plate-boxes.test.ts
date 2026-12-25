/** The nameplate boxes of a spec stand where the model has its plates: the labels and the overlay know a plate only by its box. */
import { describe, expect, it } from 'vitest';
import { buildModel, type UnitSpec } from '@openline3d/core';
import { rackFacts, rackParts } from '../src/rack-row/model';
import { rackLayout, rackRowSpec } from '../src/rack-row/spec';
import { rppSpec } from '../src/rpp/spec';
import { stsSpec } from '../src/sts/spec';
import { fakeCanvas } from './canvas';
import { wired } from './documents';

const modelOf = (node: object) =>
  buildModel(
    wired(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'X', ...node },
      ],
      [['U', 'X']],
    ),
  );
const platesOf = (spec: UnitSpec, node: object) => spec.resolve({ model: modelOf(node), ids: ['X'] }).parts.filter((p) => p.part === 'nameplate');

describe('nameplate boxes', () => {
  it('a rack row has a sign at each end, at the height where it is drawn', () => {
    const node = { type: 'load', load: 'rack-row', params: { racks: 1 } };
    fakeCanvas();
    const m = modelOf(node);
    const l = rackLayout(m, 'X');
    const plates = platesOf(rackRowSpec, node);
    expect(plates.map((p) => p.normal)).toEqual([
      [-1, 0, 0],
      [1, 0, 0],
    ]);
    // the sign is the outermost thing at each end
    const points = rackParts(rackFacts(m, 'X'), l).flatMap((p) => {
      const at = p.geometry.getAttribute('position');
      return Array.from({ length: at.count }, (_, i) => [at.getX(i), at.getY(i), at.getZ(i)] as const);
    });
    for (const { center, size, normal } of plates) {
      const sign = points.filter(([x]) => Math.abs(x - normal![0] * (l.size[0] / 2 + 0.0024)) < 1e-5);
      const span = (k: 1 | 2) => [Math.min(...sign.map((p) => p[k])), Math.max(...sign.map((p) => p[k]))] as const;
      for (const k of [1, 2] as const) {
        expect(span(k)[0]).toBeCloseTo(center[k] - size[k] / 2, 5);
        expect(span(k)[1]).toBeCloseTo(center[k] + size[k] / 2, 5);
      }
    }
  });
  it('a remote power panel has one over each side with doors', () => {
    const normals = (panels: number) => platesOf(rppSpec, { type: 'panel', params: { panels } }).map((p) => p.normal![2]);
    expect(normals(2)).toEqual([1]);
    expect(normals(4)).toEqual([1, -1]);
  });
  it('a small static switch has a narrower one than a large one', () => {
    const width = (a: number) => platesOf(stsSpec, { type: 'sts', rating: { a } })[0]!.size[0];
    expect(width(250)).toBeCloseTo(0.222);
    expect(width(1200)).toBeCloseTo(0.28);
  });
});
