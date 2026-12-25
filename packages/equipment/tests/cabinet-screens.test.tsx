/** The live parts of the cabinets, mounted without a browser: what the glass says after a change that leaves the figures alone. */
import { useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { describe, expect, it } from 'vitest';
import type { OneLine } from '@openline3d/core';
import type { EquipmentUnit } from '@openline3d/scene-kit';
import { pdu } from '../src/pdu';
import { rpp } from '../src/rpp';
import { RoofFans } from '../src/shared/critical/Moving';
import { sts } from '../src/sts';
import { ups } from '../src/ups';
import { painted } from './canvas';
import { wired } from './documents';
import { stage } from './stage';

const source = (id: string) => ({ id, type: 'utility', rating: { v: 480 } });
const load = { id: 'L', type: 'load', rating: { kw: 25 } };
const NODES: Record<string, object> = {
  ups: { type: 'ups', rating: { v: 480, kw: 100 }, params: { runtimeMin: 10 } },
  sts: { type: 'sts', rating: { v: 480, a: 250 } },
  pdu: { type: 'pdu', rating: { v: 480, vSecondary: 208, kva: 150 } },
  rpp: { type: 'panel', rating: { v: 208, a: 400 } },
};
/** what stands beside the tag while everything is in order */
const SAYS: Record<string, string> = { ups: 'On inverter', sts: 'Load on source 1', pdu: 'Supplying load', rpp: 'Supplying load' };
const doc = (kind: string, tag: string): OneLine =>
  wired(
    [source('U'), { id: 'X', tag, ...NODES[kind] }, load],
    [
      ['U', 'X'],
      ['X', 'L'],
    ],
  );

describe('a display after another document that keeps the id of its cabinet', () => {
  it.each(
    [ups, sts, pdu, rpp].flatMap((u) => [
      ['live', u.spec.kind, u],
      ['not known', u.spec.kind, u],
    ]) as [string, string, EquipmentUnit][],
  )('%s %s: shows the new tag', async (now, kind, unit) => {
    const s = await stage(unit, doc(kind, 'OLD-1'), ['X']);
    const follow = (tag?: string) =>
      s.change((x) => {
        if (tag) x.load(doc(kind, tag));
        if (now !== 'live') x.feed({ X: { state: 'unknown' } });
      });
    await follow();
    painted.length = 0;
    await follow('NEW-2');
    // the plate has it once or more, the glass writes it last of all
    const glass = painted.slice(painted.findLastIndex((t) => t === 'NEW-2'));
    expect(s.errors).toEqual([]);
    if (now === 'live') expect(glass[1]).toBe(SAYS[kind]);
    else expect(glass.at(-1)!.toLowerCase()).toContain('not known');
    await s.end();
  });
});

it('a PDU that is live from its load side does not say that it supplies a load', async () => {
  const back = wired(
    [
      source('U'),
      { id: 'I', type: 'breaker', normal: 'open' },
      { id: 'X', ...NODES.pdu },
      { id: 'B', type: 'bus', rating: { v: 208 } },
      { id: 'G', type: 'utility', rating: { v: 208 } },
    ],
    [
      ['U', 'I'],
      ['I', 'X'],
      ['X', 'B'],
      ['G', 'B'],
    ],
  );
  const s = await stage(pdu, back, ['X']);
  const view = s.session.getState().views.X!;
  expect(view).toMatchObject({ tone: 'backfeed', lineState: 'live', loadState: 'live', reverse: true });
  expect(painted).toContain('Live from the load side');
  expect(painted).not.toContain('Supplying load');
  await s.end();
});

it('roof fans that run down ask for the next frame until they stand', async () => {
  let asked = 0;
  let on = true;
  const Fans = () => {
    const set = useThree((x) => x.set);
    useLayoutEffect(() => set({ invalidate: () => void asked++ }), [set]);
    return <RoofFans at={[[0, 0, 0]]} r={0.1} on={on} />;
  };
  const s = await stage({ spec: ups.spec, Model: Fans }, doc('ups', 'X'), ['X']);
  const ask = (n: number) => {
    asked = 0;
    s.frames(n);
    return asked;
  };
  expect(ask(10)).toBe(10);
  on = false;
  await s.change(() => undefined);
  expect(ask(10)).toBe(10);
  s.frames(600);
  expect(ask(10)).toBe(0);
  await s.end();
});
