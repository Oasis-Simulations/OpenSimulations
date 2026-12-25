import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { V3 } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import type { Session } from '@openline3d/session';
import { frameOf, subjectOf } from '../src/camera/frame';
import { canOperate, handleOf, hintFor, onHandle } from '../src/camera/operate';
import { weightOf } from '../src/overlay/rank';
import { aroundOf, asides, cellAt, faceOf, outlineOf, READ, seatOf, spotFor, within, type Project, type Rect } from '../src/overlay/spot';
import { marksOf, unwritten } from '../src/overlay/Status';
import { lockWords, NOTICE, paintNotice, paintTags, stateWords } from '../src/overlay/tagText';
import { BREAK, breakOf, CODE, sidesOf, stripOf, viewOf } from '../src/overlay/tones';
import { tagged } from '../src/overlay/Labels';
import { Pace, SLOW } from '../src/pace';
import { cableOf } from '../src/space/cable';
import { spaceOf } from '../src/space/space';
import { findTarget, targetsOf, type Target } from '../src/space/targets';
import { open } from './fixtures';

const NAMES = ['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'];
const roomOf = (s: Session) => {
  const plan = compileRoom(s.getState().model, openCatalog);
  return { plan, space: spaceOf(plan), all: targetsOf(plan) };
};

describe('a lineup of which only a part is live', () => {
  it.each([
    ['industrial-mv', 'MVS', '52-M1'],
    ['data-hall-2n', 'MSB-A', '52-M-A'],
  ])('%s: %s with %s open is partly live and never de-energized', (name, group, breaker) => {
    const s = open(name);
    const before = viewOf(s.getState(), group)!;
    expect(stateWords(before)).not.toContain('De-energized');
    s.getState().apply({ cmd: 'switch.set', id: breaker, to: 'open' });
    const v = viewOf(s.getState(), group)!;
    expect(s.getState().views[breaker]!.position).toBe('open');
    expect(v.tone).toBe('split');
    expect(stateWords(v)).toBe('Partly live');
    // neither the strip at its foot nor the line on the floor may be the one of a dead cabinet
    expect(stripOf(v)).toBe(CODE.partly);
  });
  it('shows no item as de-energized while a side of it is live, in any sample with any breaker open', () => {
    for (const name of NAMES) {
      const s = open(name);
      for (const n of s.getState().model.nodes.values()) {
        if (s.getState().views[n.node.id]?.position !== 'closed') continue;
        s.getState().apply({ cmd: 'switch.set', id: n.node.id, to: 'open' });
        const st = s.getState();
        for (const id of [...Object.keys(st.views), ...Object.keys(st.groups)]) {
          const v = viewOf(st, id)!;
          const live = st.views[id] ? st.views[id]!.line || st.views[id]!.load : st.groups[id]!.live > 0;
          if (live) expect([name, n.node.id, id, stripOf(v) === CODE.dead, /de-energized/i.test(stateWords(v))]).toEqual([name, n.node.id, id, false, false]);
        }
        s.getState().reset();
      }
    }
  });
  it('starts in doubt, before the first state is written', () => {
    const d = unwritten(3);
    for (let i = 0; i < 3; i++) expect([d[i * 8], d[i * 8 + 1]]).toEqual([CODE.unknown, CODE.unknown]);
  });
});

it('marks no break where only the last position is known, and keeps what is known of both sides', () => {
  for (const position of ['open', 'closed'] as const) {
    const s = open('industrial-mv');
    // every switch as it stands, so that the sides of the tie are known without it
    const all = Object.entries(s.getState().views).flatMap(([id, v]) => (v.position ? [[id, { position: v.position }] as const] : []));
    const feed = (LT: { position: typeof position; stale?: boolean }) => s.getState().feed({ ...Object.fromEntries(all), LT });
    feed({ position });
    const at = () => viewOf(s.getState(), 'LT')!;
    expect(breakOf(at())).toBe(position === 'open' ? BREAK.open : BREAK.none);
    expect(sidesOf(at())).toEqual([CODE.live, CODE.live]);
    feed({ position, stale: true });
    expect(at().position).toBe(position);
    expect(breakOf(at())).toBe(BREAK.doubt);
    expect(sidesOf(at())).toEqual([CODE.live, CODE.live]);
  }
});

describe('words', () => {
  const v = { tone: 'dead', said: 'model', position: 'open', positionKnown: true, lineup: false, lineState: 'dead', loadBackfed: false } as const;
  it('names the source of a de-energized state, and a position that is only the last one known', () => {
    expect(stateWords(v)).toBe('Open. De-energized in the model');
    expect(stateWords({ ...v, said: 'feed' })).toBe('Open. Reported de-energized');
    expect(stateWords({ ...v, tone: 'unknown', positionKnown: false })).toMatch(/^Last known: open\. /);
  });
  it('counts locks and concludes nothing', () => {
    expect([lockWords(1), lockWords(2)]).toEqual(['1 lock reported', '2 locks reported']);
  });
  it('writes the notice into every exported picture', () => {
    const fillText = vi.fn();
    const g = { save() {}, restore() {}, scale() {}, fillRect() {}, measureText: () => ({ width: 150 }), fillText } as unknown as CanvasRenderingContext2D;
    paintNotice(g, 1600, 900, 2);
    expect(NOTICE).toBe('Model, not a measurement');
    expect(fillText.mock.calls[0]![0]).toBe(NOTICE);
    expect(fillText.mock.calls[0]![2]).toBeLessThan(450);
  });
});

it('keeps the whole of a long name on its tag in a picture', () => {
  const box = { x: 0, y: 0, w: 0, h: 0 };
  const written: [string, number, number][] = [];
  const g = {
    ...Object.fromEntries(['save', 'restore', 'scale', 'beginPath', 'fill'].map((k) => [k, () => undefined])),
    measureText: (s: string) => ({ width: s.length * 11 }),
    roundRect: (x: number, y: number, w: number, h: number) => Object.assign(box, { x, y, w, h }),
    fillText: (s: string, x: number, y: number) => written.push([s, x, y]),
  } as unknown as CanvasRenderingContext2D;
  const text = 'W'.repeat(64);
  paintTags(g, [{ text, view: null, strong: false, shown: true, x: 400, y: 300, w: 350, h: 51, line: null }], 1);
  expect(box).toEqual({ x: 225, y: 249, w: 350, h: 51 });
  expect(written.map(([s]) => s).join('')).toBe(text);
  for (const [s, x, y] of written) {
    expect(x + s.length * 11).toBeLessThanOrEqual(box.x + box.w);
    expect(y).toBeLessThan(box.y + box.h);
  }
});

describe('which tags stay', () => {
  const none = { selected: false, hovered: false, named: true, size: 1 };
  it('puts sources and switchgear before panels, and small loads last', () => {
    const w = (kind: string) => weightOf(null, { ...none, kind });
    const order = ['utility-service', 'lv-switchgear', 'ups', 'ats', 'mcc', 'pdu', 'rpp', 'pump'].map(w);
    expect([...order].sort((a, b) => b - a)).toEqual(order);
  });
  it('keeps the selection first and then a reported lock, whatever is under the pointer', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ 'MD1-A': { lockCount: 2 } });
    const locked = viewOf(s.getState(), 'MD1-A')!;
    expect(locked.lockCount).toBe(2);
    const at = (v: typeof locked | null, q: Partial<typeof none>) => weightOf(v, { ...none, named: false, ...q });
    expect(at(null, { selected: true })).toBeGreaterThan(at(locked, {}));
    expect(at(locked, {})).toBeGreaterThan(at(null, { hovered: true, size: 9 }));
    expect(at(null, {})).toBe(-1);
  });
});

describe.each(NAMES)('the tag of a selected device in %s', (name) => {
  const s = open(name);
  const { space, all } = roomOf(s);
  /** The camera before an item, and where a point lands in the pane from there. */
  const before = (t: Target, pane: { width: number; height: number }, far: number) => {
    const { pose, fov } = frameOf(subjectOf(t, all), space, all, { aspect: pane.width / pane.height });
    const cam = new THREE.PerspectiveCamera(fov, pane.width / pane.height, 0.1, far);
    cam.position.set(...pose.eye);
    cam.lookAt(...pose.at);
    cam.updateMatrixWorld();
    const v = new THREE.Vector3();
    const project: Project = (p) => {
      v.set(...p).project(cam);
      return v.z < 1 ? [(v.x * 0.5 + 0.5) * pane.width, (0.5 - v.y * 0.5) * pane.height] : null;
    };
    return { pose, project };
  };
  const pane = { width: 830, height: 550 };
  const hit = (a: Rect, b: Rect) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1;

  it('lies on no nameplate, handle or screen of another one, and on no other device', () => {
    const bad: string[] = [];
    let n = 0;
    for (const t of tagged(all).filter((q) => !q.body)) {
      const { pose, project } = before(t, pane, 500);
      const a = aroundOf(t, all, pose.eye, project, pane)!;
      const [w, h] = [190, 38];
      const p = spotFor(w, h, a);
      const r: Rect = [p.x, p.y, p.x + w, p.y + h];
      n++;
      if (a.read.some((q) => hit(r, q))) bad.push(`${t.id} lies on a plate`);
      const mid = [p.x + w / 2, p.y + h / 2] as const;
      const on = (q: Rect) => mid[0] > q[0] && mid[0] < q[2] && mid[1] > q[1] && mid[1] < q[3];
      if (a.cells.some(on) && !on(a.own)) bad.push(`${t.id} lies on another device`);
      if (r[0] < 0 || r[1] < 0 || r[2] > pane.width || r[3] > pane.height) bad.push(`${t.id} is cut`);
    }
    expect(n).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  });

  it('has the tag of each neighbour on the blank part of its own cell or off the lineup, never on another cell', () => {
    const bad: string[] = [];
    let seated = 0;
    const pane = { width: 888, height: 562 };
    const cells = all.filter((t) => t.part === 'cell' && !t.body);
    const at = (p: readonly [number, number], q: Rect) => p[0] > q[0] && p[0] < q[2] && p[1] > q[1] && p[1] < q[3];
    for (const t of tagged(all).filter((q) => q.part === 'cell' && !q.body)) {
      const { pose, project } = before(t, pane, 1000);
      const body = outlineOf(all.find((q) => q.body && q.host === t.host)!, true, project);
      for (const n of cells.filter((q) => q.host === t.host && q.id !== t.id)) {
        const others = cells.filter((q) => q.host === t.host && q.id !== n.id);
        const own = all.filter((q) => q.id === n.id && READ.has(q.part));
        const [w, h] = [86, 38];
        const seat = seatOf(w, h, n, own, project, pane);
        if (seat) {
          seated++;
          const face = faceOf(n, project)!;
          for (const x of [-w / 2, w / 2]) for (const y of [-h / 2, h / 2]) if (!within(face, seat.x + x, seat.y + y)) bad.push(`${n.id} hangs over its cell`);
          if (cellAt(seat.x, seat.y, others, pose.eye, project)) bad.push(`${n.id} lies on another device`);
          if (own.some((q) => at([seat.x, seat.y], outlineOf(q, false, project)!))) bad.push(`${n.id} lies on its own plate or window`);
        }
        const face = outlineOf(n, false, project);
        if (!body || !face) continue;
        // the tag off the lineup is over, beside or under all of it
        for (const [x, y] of asides(w, h, face, body))
          if (x + w / 2 > body[0] && x - w / 2 < body[2] && y > body[1] && y - h < body[3]) bad.push(`${n.id} has a place on the lineup`);
      }
    }
    expect(bad).toEqual([]);
    expect(seated).toBeGreaterThan(0);
  });

  it('can be worked at its handle, and nowhere else on it', () => {
    let n = 0;
    for (const t of tagged(all).filter((q) => !q.body)) {
      const v = viewOf(s.getState(), t.id);
      if (!canOperate(v)) continue;
      n++;
      const h = handleOf(all, t.id)!;
      const eye = (x: V3): V3 => [x[0] + h.normal[0] * 2, x[1], x[2] + h.normal[2] * 2];
      const d: V3 = [-h.normal[0], 0, -h.normal[2]];
      expect(onHandle(all, t.id, eye(h.center), d)).toBe(true);
      expect(onHandle(all, t.id, eye([h.center[0], h.center[1] + h.size[1] / 2 + 0.05, h.center[2]]), d)).toBe(false);
      expect(hintFor(v)).toBe(`Click the handle to ${v!.position === 'closed' ? 'open' : 'close'}`);
    }
    expect(n).toBeGreaterThan(3);
  });
});

it('draws the state line of a wall unit at the unit, not on the floor under it', () => {
  const { plan, space, all } = roomOf(open('commercial-service'));
  const wall = new Set(plan.units.filter((u) => u.siting === 'wall').map((u) => u.key));
  const marks = marksOf(all, space.floorAt, (k) => wall.has(k)).filter((m) => m.shape === 2 && wall.has(all[m.target]!.host));
  expect(marks.length).toBeGreaterThan(0);
  for (const m of marks) {
    const t = findTarget(all, all[m.target]!.id)!;
    expect(Math.abs(m.center[1] - (t.center[1] - t.size[1] / 2))).toBeLessThan(0.05);
  }
});

it('knows the way and the middle of every connection that leaves its lineup', () => {
  const { plan } = roomOf(open('industrial-mv'));
  for (const r of plan.routes) {
    const c = cableOf(plan, r.edge);
    expect(!!c).toBe(r.kind !== 'internal' && r.pts.length > 1);
    if (c) for (const p of [c.mid, ...c.pts]) expect(p[1]).toBeGreaterThanOrEqual(0.05);
  }
  expect(cableOf(plan, 'no such edge')).toBeNull();
});

it('gives both sides of a partly live lineup the mark for partly live', () => {
  expect(sidesOf({ tone: 'split', lineState: 'live', loadState: 'live', loadBackfed: false, reverse: false, lineup: true })).toEqual([CODE.partly, CODE.partly]);
});

describe('the pace of drawing', () => {
  afterEach(() => vi.useRealTimers());
  it('draws at once while something moves, a few times a second for marks, and never for nobody', () => {
    vi.useFakeTimers();
    const view = { awake: true, resting: false };
    const draw = vi.fn();
    const pace = new Pace(view as never, draw);
    pace.ask();
    expect(draw).toHaveBeenCalledTimes(1);
    view.awake = false;
    // marks ask again after every picture
    draw.mockImplementation(() => pace.ask());
    pace.ask();
    vi.advanceTimersByTime(1000);
    expect(draw.mock.calls.length - 1).toBeLessThanOrEqual(Math.ceil(1000 / SLOW));
    expect(draw.mock.calls.length).toBeGreaterThan(5);
    view.resting = true;
    const n = draw.mock.calls.length;
    vi.advanceTimersByTime(5000);
    pace.ask();
    vi.advanceTimersByTime(5000);
    expect(draw).toHaveBeenCalledTimes(n);
  });
});
