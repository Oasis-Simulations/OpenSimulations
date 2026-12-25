/** The feeds of a rack row: the sign, the lamps, the rack PDUs and the picture behind them tell of the same ones. */
import { describe, expect, it } from 'vitest';
import { buildModel } from '@openline3d/core';
import { fasciaPlane, outletPlane, REAR } from '../src/rack-row/fascia';
import { rackFacts, signLines } from '../src/rack-row/model';
import { PDU, rackLayout, rackRowSpec } from '../src/rack-row/spec';
import { wired } from './documents';

const row = (...ports: string[]) =>
  buildModel(
    wired(
      [...ports.map((_, i) => ({ id: `P${i}`, type: 'panel' })), { id: 'L', type: 'load', load: 'rack-row' }],
      ports.map((p, i) => [`P${i}`, 'L', p]),
    ),
  );
const sign = (...ports: string[]) => signLines(rackFacts(row(...ports), 'L'), null);

describe('feeds of a rack row', () => {
  it('names each cord by the terminal that the model gives it', () => {
    expect(row('', 'feedA').links.map((l) => l.b)).toEqual(['L#feedB', 'L#feedA']);
    expect(sign('', 'feedA')).toEqual(['Feed B: P0', 'Feed A: P1']);
    expect(sign('', '')).toEqual(['Feed A: P0', 'Feed B: P1']);
    expect(sign('feedB')).toEqual(['Fed from P0']);
  });
  it('has one rack PDU where two cords meet on one side', () => {
    const model = row('feedB', 'feedB');
    const u = rackRowSpec.resolve({ model, ids: ['L'] });
    expect(rackLayout(model, 'L').feeds).toEqual(['B']);
    expect(u.parts.filter((p) => p.part.startsWith('feed')).map((p) => p.part)).toEqual(['feedB']);
    expect(u.ports.filter((p) => p.end === 'line')).toHaveLength(1);
  });
  it('keeps the outlets of a rack PDU out of the picture of the rear', () => {
    const across = (g: ReturnType<typeof fasciaPlane>) => {
      const uv = g.getAttribute('uv');
      const u = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
      return [Math.min(...u), Math.max(...u)] as const;
    };
    for (const units of [42, 48]) {
      const rear = fasciaPlane(REAR, units);
      const [u0, u1] = across(rear);
      expect(u0).toBeCloseTo(across(outletPlane(0, PDU.w, PDU.h))[1], 6);
      expect(u1).toBeCloseTo(across(outletPlane(1, PDU.w, PDU.h))[0], 6);
      // as wide as the part of the picture that it shows
      const front = fasciaPlane(0, units);
      rear.computeBoundingBox();
      front.computeBoundingBox();
      expect(rear.boundingBox!.max.x / front.boundingBox!.max.x).toBeCloseTo((u1 - u0) * 4, 6);
    }
  });
});
