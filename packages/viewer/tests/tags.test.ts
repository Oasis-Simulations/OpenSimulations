/** Tags: what the pointer and the keys reach through them, and what a feed may write on them. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseOneLine } from '@openline3d/core';
import { createSession, FEED_POSITION, type Session } from '@openline3d/session';
import { canOperate, hintFor } from '../src/camera/operate';
import { ARROWS, tagAt, tagBeside, type Standing } from '../src/overlay/reach';
import { FIRST, roleOf } from '../src/overlay/rank';
import { crownOf, onPlate, type Project } from '../src/overlay/spot';
import { BACKFED, CLASH_WORDS, stateWords, tagHtml } from '../src/overlay/tagText';
import { CODE, markOf, sidesOf, stripOf, viewOf } from '../src/overlay/tones';

const open = (name: string): Session => {
  const doc = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!doc.ok) throw new Error(`${name} is not valid`);
  return createSession(doc.doc);
};
const tag = (id: string, x: number, y: number, more: Partial<Standing> = {}) => ({ id, shown: true, weight: 100, x, y, w: 60, h: 20, ...more });

describe('the tag under the pointer', () => {
  // x is the middle and y the lower edge
  const tags = [tag('A', 100, 100), tag('B', 200, 100), tag('gone', 300, 100, { shown: false }), tag('over', 205, 95, { weight: 5000, w: 20, h: 10 })];
  it('is the one whose chip covers the point, and none beside it', () => {
    expect(tagAt(tags, 100, 90)?.id).toBe('A');
    expect(tagAt(tags, 71, 81)?.id).toBe('A');
    expect(tagAt(tags, 69, 90)).toBeNull();
    expect(tagAt(tags, 100, 101)).toBeNull();
    expect(tagAt(tags, 100, 79)).toBeNull();
  });
  it('is the one drawn on top, and never one that is not shown', () => {
    expect(tagAt(tags, 205, 90)?.id).toBe('over');
    expect(tagAt(tags, 180, 90)?.id).toBe('B');
    expect(tagAt(tags, 300, 90)).toBeNull();
  });
});

it('goes from tag to tag with the arrow keys, straight on before aslant, and stops at the last one', () => {
  const [a, b, c, d] = [tag('a', 100, 100), tag('b', 220, 110), tag('c', 190, 300), tag('d', 100, 200)];
  const all = [a, b, c, d];
  expect(tagBeside(all, a, ARROWS.ArrowRight!)?.id).toBe('b');
  expect(tagBeside(all, a, ARROWS.ArrowDown!)?.id).toBe('d');
  expect(tagBeside(all, b, ARROWS.ArrowLeft!)?.id).toBe('a');
  expect(tagBeside(all, a, ARROWS.ArrowUp!)).toBeNull();
});

it('gives services, generators, transfer switches, UPS and main lineups a tag before everything else', () => {
  const first = ['utility-service', 'generator', 'ats', 'sts', 'ups', 'mv-switchgear', 'lv-switchgear', 'switchboard'].map(roleOf);
  const rest = ['padmount-transformer', 'dry-transformer', 'mcc', 'pdu', 'rpp', 'panelboard', 'battery-cabinet', 'pump', 'chiller', undefined].map(roleOf);
  expect(Math.min(...first)).toBeGreaterThanOrEqual(FIRST);
  expect(Math.max(...rest)).toBeLessThan(FIRST);
});

describe('a device that a feed follows', () => {
  it('offers no handle and says where the position comes from', () => {
    const s = open('data-hall-2n');
    const id = '52-M-A';
    expect(canOperate(viewOf(s.getState(), id))).toBe(true);
    expect(hintFor(viewOf(s.getState(), id))).toBe('Click the handle to open');
    for (const position of ['open', 'closed'] as const) {
      s.getState().feed({ [id]: { position } });
      const v = viewOf(s.getState(), id);
      expect(v!.position).toBe(position);
      expect(canOperate(v)).toBe(false);
      expect(hintFor(v)).toBe(FEED_POSITION);
    }
  });
  it('says nothing about a bus or a lineup, which nobody operates', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ '52-M-A': { position: 'open' } });
    for (const id of ['MSB-A', ...s.getState().model.assemblies.get('MSB-A')!.buses]) expect(hintFor(viewOf(s.getState(), id))).toBe('');
  });
});

describe('a side that is live from behind', () => {
  const at = (s: Session, id: string) => viewOf(s.getState(), id)!;
  it('has the colour and the word of a backfed one, and only on an open device', () => {
    const s = open('industrial-mv');
    // closed and fed the normal way: live on both sides, never backfed
    for (const id of ['LM1', 'LM2']) expect(sidesOf(at(s, id))).toEqual([CODE.live, CODE.live]);
    s.getState().apply({ cmd: 'switch.set', id: 'LM1', to: 'open' });
    expect(sidesOf(at(s, 'LM1'))).toEqual([CODE.live, CODE.dead]);
    expect(stateWords(at(s, 'LM1'))).not.toContain(BACKFED);
    s.getState().apply({ cmd: 'switch.set', id: 'LT', to: 'closed' });
    const v = at(s, 'LM1');
    expect(v.loadBackfed).toBe(true);
    expect(sidesOf(v)).toEqual([CODE.live, CODE.backfeed]);
    // its own supply is live as well: the unit is live, and the mark of the load side tells the rest
    expect(stripOf(v)).toBe(CODE.live);
    expect(stateWords(v)).toBe(`Open. Line side live. ${BACKFED}`);
    for (const id of ['LM2', 'LT']) expect(sidesOf(at(s, id))).not.toContain(CODE.backfeed);
    // without the supply it is live from behind only
    s.getState().apply({ cmd: 'switch.set', id: '52-F11', to: 'open' });
    const w = at(s, 'LM1');
    expect(w.lineState).toBe('dead');
    expect([markOf(w), stripOf(w), stateWords(w)]).toEqual(['backfeed', CODE.backfeed, `Open. ${BACKFED}`]);
  });
});

it('offers no close that an interlock refuses, and says why', () => {
  const s = open('industrial-mv');
  const v = viewOf(s.getState(), 'LT')!;
  expect(v.position).toBe('open');
  expect(v.closeRefused).toBeTruthy();
  expect([canOperate(v), hintFor(v)]).toEqual([false, v.closeRefused]);
  s.getState().apply({ cmd: 'switch.set', id: 'LM1', to: 'open' });
  expect([canOperate(viewOf(s.getState(), 'LT')), hintFor(viewOf(s.getState(), 'LT'))]).toEqual([true, 'Click the handle to close']);
  expect(canOperate(viewOf(s.getState(), 'LM2'))).toBe(true);
  // the state says "Racked out" already, and there is no handle to click
  const out = { ...v, position: 'racked-out' as const, closeRefused: null };
  expect([canOperate(out), hintFor(out)]).toEqual([false, '']);
  expect(stateWords(out)).toContain('Racked out');
});

it('says that a feed does not match the model with and without the pointer on the tag, and never the state of the model as its word', () => {
  vi.stubGlobal('CSS', { supports: () => true });
  const s = open('data-hall-2n');
  s.getState().feed({ 'MSB-BUS-A': { state: 'dead' } });
  const v = viewOf(s.getState(), 'MSB-BUS-A')!;
  expect(v.conflict).toBeTruthy();
  for (const strong of [false, true]) {
    const feed = tagHtml('MSB-BUS-A', v, strong).split('class="feed"')[1]!;
    expect(feed).toContain(CLASH_WORDS);
    expect(feed).not.toContain('Live');
  }
  vi.unstubAllGlobals();
});

it('gives the word of the feed as its own, and the state of the model apart from it', () => {
  vi.stubGlobal('CSS', { supports: () => true });
  const s = open('commercial-service');
  // the feed calls the generator dead, and the model does not know yet what it did before
  s.getState().feed({ UTIL: { state: 'energized' }, M1: { position: 'closed' }, 'GEN-1': { state: 'dead' }, F6: { position: 'open' } });
  const lines = (id: string, strong: boolean) => {
    const [head, feed] = tagHtml(id, viewOf(s.getState(), id), strong).split('<p class="feed"');
    const words = (html: string) =>
      html
        .replace(/^[^<]*>/, '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return [words(head!), words(feed!)];
  };
  expect(viewOf(s.getState(), 'GEN-1')!.tone).toBe('unknown');
  for (const strong of [false, true]) expect(lines('GEN-1', strong)).toEqual(['GEN-1 Unknown', 'FEED De-energized']);
  // where both say the same, the sign beside the name is enough
  expect(lines('UTIL', false)).toEqual(['UTIL', 'FEED Energized']);
  // it told a position and no state, so no state is put into its mouth; and the line is never empty
  for (const strong of [false, true]) expect(lines('F6', strong)[1]).toBe('FEED Open');
  expect(lines('M1', true)).toEqual(['M1 Closed. Live', 'FEED Closed']);
  vi.unstubAllGlobals();
});

it('writes a label from a feed only when it is a reference', () => {
  vi.stubGlobal('CSS', { supports: () => true });
  const s = open('data-hall-2n');
  const shown = (label: string) => {
    s.getState().feed({ '52-M-A': { lockCount: 1, label } });
    return tagHtml('52-M-A', viewOf(s.getState(), '52-M-A'), true);
  };
  for (const text of ['Pump work', 'READY TO WORK', 'OFF', 'CLEAR']) expect(shown(text)).not.toContain(text);
  expect(shown('JOB 4471').split('JOB 4471')).toHaveLength(2);
  expect(shown('JOB 4471')).toContain('1 lock reported');
  // without the pointer on it the tag has only a sign for the state, and that has words too
  expect(tagHtml('UTIL-A', viewOf(s.getState(), 'UTIL-A'), false)).toContain('aria-label="Live"');
  vi.unstubAllGlobals();
});

describe('the place over an item', () => {
  // looking down on a yard: what is higher lands further up and further to the right
  const project: Project = ([x, y, z]) => [x * 10 + y * 8, 200 + z * 10 - y * 30];
  const pole = (x: number) => ({ center: [x, 6, 0] as [number, number, number], size: [3, 12, 1] as [number, number, number], body: true });
  it('of a pole whose top is out of the pane is on the pole itself, where that leaves the pane', () => {
    const at = crownOf(pole(10), project, 28)!;
    expect(at[1]).toBeGreaterThanOrEqual(28);
    expect(at[1]).toBeLessThan(30);
    // the pole at this height, not at its top, which lands 96 to the right of its foot
    expect(at[0]).toBeCloseTo(100 + ((200 - at[1]) / 30) * 8, 0);
  });
  it('is given up near a deep cabinet where the tag would lie on the plate of one breaker', () => {
    // the eye stands before the front and looks along -z: a pixel is a centimetre at any depth
    const flat: Project = ([x, y]) => [400 + x * 100, 300 - y * 100];
    const plate = {
      id: 'B1',
      host: 'M',
      part: 'nameplate',
      body: false,
      center: [0, 2, 1] as [number, number, number],
      size: [0.3, 0.1, 0.01] as [number, number, number],
      rotY: 0,
      normal: [0, 0, 1] as [number, number, number],
      room: null,
    };
    expect(onPlate([380, 90, 440, 110], [plate], [0, 1.6, 3], flat)).toBe(true);
    expect(onPlate([380, 60, 440, 80], [plate], [0, 1.6, 3], flat)).toBe(false);
    // from behind nobody reads it
    expect(onPlate([380, 90, 440, 110], [plate], [0, 1.6, -3], flat)).toBe(false);
  });
  it('of everything else is its top', () => {
    const low = { center: [10, 1, 0] as [number, number, number], size: [1, 2, 1] as [number, number, number], body: true };
    expect(crownOf(low, project, 28)).toEqual(project([10, 2.14, 0]));
  });
});
