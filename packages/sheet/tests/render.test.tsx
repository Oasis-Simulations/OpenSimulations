import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, SWITCHING, type OneLine } from '@openline3d/core';
import { FAR_PX, farBox, farLabels, farTags, labelBox, layoutSheet, READ } from '@openline3d/layout';
import { createSession, SessionProvider } from '@openline3d/session';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { document, DOCUMENTS, fourteenFeeders, onePanel, plant, sixSets } from '../../layout/tests/sheet-rules';
import { nodeName, SheetEditor, SheetView } from '../src/index';
import { pageOf } from '../src/Frame';
import { OFF_W } from '../src/marks';
import { farWords, hidden, marksOf, nearWords, wireBox } from '../src/parts';
import { firstView, slideTo, type Eye, type Rect } from '../src/viewport';

const load = (name: string): OneLine => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(r.issues[0]!.text);
  return r.doc;
};
const alone = (() => {
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 'one', name: 'One', nodes: [{ id: 'U', type: 'utility' }], edges: [] });
  if (!r.ok) throw new Error('bad test document');
  return r.doc;
})();
const live = (doc: OneLine) => {
  const session = createSession(doc);
  return renderToString(
    <SessionProvider session={session}>
      <SheetView operate />
    </SessionProvider>,
  );
};

/** The edges of the paper that do not lie inside the pane with a margin. */
const edgesOutside = ([x, y, w, h]: Rect, eye: Eye, right: number, foot: number): string[] =>
  Object.entries({ left: eye.k * x + eye.x, top: eye.k * y + eye.y, right: right - eye.k * (x + w) - eye.x, foot: foot - eye.k * (y + h) - eye.y })
    .filter(([, gap]) => gap < 5)
    .map(([edge]) => edge);

describe('the live sheet', () => {
  it.each(['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'])('draws every item of %s with a name', (name) => {
    const doc = load(name);
    const html = live(doc);
    for (const n of doc.nodes) expect(html.includes(`data-id="${n.id}"`), n.id).toBe(true);
    expect(html.match(/class="ols-node /g)!.length).toBe(doc.nodes.length);
    expect(html.includes('Sample drawing')).toBe(true);
  });
  it('gives every wire an id, so that a click can select it', () => {
    const doc = load('server-room');
    const html = live(doc);
    expect(html.match(/class="ols-run"/g)!.length).toBe(doc.edges.length);
    for (const e of doc.edges) expect(html.includes(`data-id="${e.id.replaceAll('>', '&gt;')}"`), e.id).toBe(true);
  });
  it('says position, state, current and what another system reported', () => {
    const doc = load('industrial-mv');
    expect(/aria-label="Breaker 52-M1( [^",]+)?, closed, live, [\d,]+ A"/.test(live(doc))).toBe(true);
    const s = createSession(doc);
    const name = (id: string) => nodeName(s.getState().views[id]!);
    s.getState().apply({ cmd: 'switch.set', id: 'LF11', to: 'open' });
    expect(name('LF11')).toMatch(/^Breaker LF11, open, live on the supply side only/);
    expect(name('MC11')).toContain('de-energized in the model');
    s.getState().feed({ LF11: { lockCount: 3, label: 'JOB 4471' } });
    expect(name('LF11')).toContain('3 locks reported by another system, JOB 4471');
  });
  it('draws a one-line with one item', () => expect(live(alone).includes('data-id="U"')).toBe(true));
});

describe('what the live sheet must show', () => {
  const view = (doc: OneLine, work: (s: ReturnType<typeof createSession>['getState']) => void = () => undefined, operate = true) => {
    const session = createSession(doc);
    work(session.getState);
    // on a server React asks for the first state of the store; here the picture is of the present one
    session.getInitialState = session.getState;
    return renderToString(
      <SessionProvider session={session}>
        <SheetView operate={operate} />
      </SessionProvider>,
    );
  };
  /** the markup of one item, up to the next one */
  const item = (html: string, id: string) => {
    const from = html.indexOf(`data-id="${id}"`);
    return html.slice(from, html.indexOf('data-id="', from + 9));
  };
  const group = (html: string, id: string) => new RegExp(`ols-group ols-g-([a-z]+)" data-id="${id}"`).exec(html)?.[1];

  it('marks a device that is not in its normal position, and only that', () => {
    const doc = load('industrial-mv');
    const before = view(doc);
    expect(before.match(/class="ols-off"/g)).toHaveLength(1); // the one in the legend
    expect(item(before, '52-T')).toContain('normally open');
    expect(item(before, '52-T')).toContain('N.O.');
    const after = view(doc, (s) => void s().apply({ cmd: 'switch.set', id: 'LF11', to: 'open' }));
    expect(item(after, 'LF11')).toContain('class="ols-off"');
    expect(item(after, 'LF11')).toContain('not in its normal position');
    expect(item(after, 'LF12')).not.toContain('class="ols-off"');
    // open because it is normally open: nothing to mark, but still N.O.
    expect(item(after, '52-T')).not.toContain('class="ols-off"');
  });
  it('never covers a symbol, a bus or a word with the mark of an off-normal device or a lock', () => {
    const docs: unknown[] = [
      ...['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'].map(load),
      fourteenFeeders(),
      ...Array.from({ length: 12 }, (_, i) => plant(i)),
    ];
    const bad: string[] = [];
    for (const d of docs) {
      const r = parseOneLine(d);
      if (!r.ok) throw new Error(r.issues[0]!.text);
      const model = buildModel(r.doc);
      const layout = layoutSheet(model);
      const tags = farTags(model, layout);
      const byId = new Map(tags.map((t) => [t.id, t]));
      const big = farLabels(layout, tags);
      for (const view of ['near', 'far'])
        for (const n of Object.values(layout.nodes)) {
          if (!SWITCHING.has(model.nodes.get(n.id)!.node.type)) continue;
          const words = view === 'near' ? nearWords : farWords(byId, big, n.id);
          const off = marksOf(layout, n, true, 0, null, words);
          bad.push(...hidden(layout, [off.x, off.y, OFF_W[off.narrow ? 1 : 0], off.narrow ? 22 : 13], words).map((h) => `${view}: OFF NORMAL of ${n.id} on ${h}`));
          const lock = marksOf(layout, n, false, 2, null, words).lock!;
          bad.push(...hidden(layout, [lock.x, lock.y, lock.w, 13], words).map((h) => `${view}: lock of ${n.id} on ${h}`));
        }
    }
    expect(bad).toEqual([]);
  });
  it('takes the outline of a lineup from the state of the whole lineup', () => {
    const doc = load('industrial-mv');
    expect(group(view(doc), 'MCC-1')).toBe('live');
    // the breaker above is open, the bus is dead, and nothing in the lineup is live
    const dead = view(doc, (s) => void s().apply({ cmd: 'switch.set', id: 'LF11', to: 'open' }));
    expect(group(dead, 'MCC-1')).toBe('dead');
    expect(group(dead, 'USS')).not.toBe('dead');
    const unknown = view(doc, (s) => void s().feed({ LF11: { position: 'open' }, 'MCC-1-BUS': { state: 'unknown' } }));
    expect(group(unknown, 'MCC-1')).not.toBe('dead');
    expect(group(unknown, 'MCC-1')).not.toBe('live');
  });
  it('never draws what is unknown as de-energized', () => {
    const doc = load('industrial-mv');
    const html = view(doc, (s) => {
      s().feed({ LF11: { position: 'open' } });
      s().feed({ LF11: { position: null } }, true);
    });
    expect(item(html, 'LF11')).toContain('position unknown, last known open');
    for (const id of ['MCC-1-BUS', 'MC11', 'P-101']) {
      expect(item(html, id), id).toContain('state unknown');
      expect(html, id).toMatch(new RegExp(`ols-node ols-line-unknown ols-load-unknown" data-id="${id}"`));
    }
  });
  it('offers one button for a selected device, and none for anything else', () => {
    const doc = load('data-hall-2n');
    const offer = (id: string | null, operate = true) => / aria-label="(Open|Close|Reset) [^"]+"/.exec(view(doc, (s) => s().select(id), operate))?.[0] ?? null;
    expect(offer('52-M-A')).toBe(' aria-label="Open 52-M-A"');
    expect(offer('MBB-A')).toBe(' aria-label="Close MBB-A"');
    expect(offer('52-M-A', false)).toBeNull();
    for (const id of [null, 'MSB-BUS-A', 'UPS-A', 'ATS1-A']) expect(offer(id), String(id)).toBeNull();
  });
  it('offers nothing for a device whose position comes from a feed, and says why', () => {
    const doc = load('data-hall-2n');
    const fed = (id: string, position: 'open' | 'closed' | null) =>
      view(doc, (s) => {
        s().feed({ [id]: { position: position ?? 'open' } });
        if (!position) s().feed({ [id]: { position: null } }, true);
        s().select(id);
      });
    for (const id of ['52-M-A', 'MBB-A'])
      for (const position of ['open', 'closed', null] as const) {
        const html = fed(id, position);
        expect(html, `${id} ${position}`).not.toMatch(/ aria-label="(Open|Close|Reset) /);
        expect(html, `${id} ${position}`).toContain('Position comes from the feed');
      }
    // its neighbour is still ours
    expect(
      view(doc, (s) => {
        s().feed({ '52-M-A': { position: 'open' } });
        s().select('MBB-A');
      }),
    ).toContain(' aria-label="Close MBB-A"');
  });
  it('puts a label of the feed on the drawing only when it refers to a job, a permit or a zone', () => {
    const doc = load('industrial-mv');
    const said = (label: string) =>
      view(doc, (s) => {
        s().feed({ LF11: { label } });
        s().select('LF11');
      });
    expect(item(said('ZONE 4'), 'LF11')).toContain('>ZONE 4<');
    for (const words of ['Pump work', 'READY', 'LOTO 4471', 'ready to work on']) expect(said(words), words).not.toContain(words);
  });
  it('shows the tag of a lineup that differs from the tag of its bus, near and far', () => {
    const html = view(load('data-hall-2n'));
    expect(html).toMatch(/class="ols-lineup-name"[^>]*>MBC-A {2}BYPASS CABINET</);
    expect(html).toMatch(/class="ols-far ols-far-lineup"[^>]*>MBC-A</);
  });
  it('keeps the numbers of a static transfer switch off its thyristors', () => {
    const doc = load('server-room');
    const html = item(view(doc), 'STS-1');
    const letters = [...html.matchAll(/class="ols-port" x="(-?\d+)"[^>]*>(\d)</g)].map((m) => [Number(m[1]), m[2]]);
    expect(letters.map((l) => l[1])).toEqual(['1', '2']);
    // a thyristor is 5 wide on each side of 20, a letter 2.5
    for (const [x] of letters) expect(20 - Math.abs(x as number)).toBeGreaterThanOrEqual(8.5);
  });
  it('marks what was read with doubt and never checked', () => {
    const d = load('server-room');
    const doc: OneLine = { ...d, nodes: d.nodes.map((n) => (n.id === 'DM' ? { ...n, source: { confidence: 0.5 } } : n)) };
    const html = view(doc);
    // one on the item and one in the legend, which explains it
    expect(item(html, 'DM')).toContain('class="ols-unread"');
    expect(item(html, 'DM')).toContain('read from a file, not checked');
    expect(html.match(/class="ols-unread"/g)).toHaveLength(2);
    expect(html).toContain('Reading not checked');
    expect(view(d)).not.toContain('class="ols-unread"');
  });
  it('draws all symbols of the plant in the legend, and the two halves of a medium-voltage breaker', () => {
    const html = view(load('industrial-mv'));
    const keys = html.slice(0, html.indexOf('ols-group'));
    for (const word of ['Utility service', 'Transformer', 'Drawout circuit breaker', 'Medium-voltage circuit', 'Starter: breaker', 'Motor load', 'OFF NORMAL', 'not a test'])
      expect(keys, word).toContain(word);
    expect(keys).toContain('ols-knock');
  });
});

describe('the first view', () => {
  const docs: [string, unknown][] = [
    ...['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'].map((id): [string, unknown] => [id, load(id)]),
    ...DOCUMENTS.map((id): [string, unknown] => [id, document(id)]),
    ['six sets', sixSets()],
    ['fourteen feeders', fourteenFeeders()],
    ['one panel', onePanel()],
  ];
  // the pane in the studio beside the room at 1440 x 900, 1280 x 800 and 1024 x 768, alone, on a large screen, and on a phone
  const PANES = [
    [547, 595],
    [472, 495],
    [420, 440],
    [1440, 595],
    [1100, 1000],
    [390, 560],
  ] as const;
  it.each(docs)('shows all of %s, every tag whole and on one line, and N.O. at every open device', (_, d) => {
    const r = parseOneLine(d);
    if (!r.ok) throw new Error(r.issues[0]!.text);
    const model = buildModel(r.doc);
    const layout = layoutSheet(model);
    const page = pageOf(model, layout);
    const tags = farTags(model, layout);
    const open = [...model.nodes.values()].filter((n) => SWITCHING.has(n.node.type) && n.node.normal === 'open').length;
    for (const [w, h] of PANES) {
      const { eye, rail, alone } = firstView(w, h, page.page, page.small, 48);
      const [right, foot] = rail === 'side' ? [w - 48, h] : [w, h - 48];
      const near = eye.k >= READ;
      const words = near
        ? Object.values(layout.nodes).map((n) => [n.id, labelBox(n.label), n.label.lines.join(' ').includes('N.O.')] as const)
        : tags.map((t) => [t.id, farBox(t, Math.min(t.size, FAR_PX / eye.k)), t.open] as const);
      const at = words.map(([id, b, no]) => ({ id, no, l: eye.k * b[0] + eye.x, t: eye.k * b[1] + eye.y, r: eye.k * (b[0] + b[2]) + eye.x, b: eye.k * (b[1] + b[3]) + eye.y }));
      expect(
        at.filter((a) => a.l < 2 || a.t < 2 || a.r > right - 2 || a.b > foot - 2).map((a) => a.id),
        `${w} x ${h}, cut`,
      ).toEqual([]);
      const over = at.flatMap((a, i) => at.slice(i + 1).flatMap((b) => (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b ? [`${a.id} on ${b.id}`] : [])));
      expect(over, `${w} x ${h}`).toEqual([]);
      expect(at.filter((a) => a.no)).toHaveLength(open);
      expect(edgesOutside(alone ? page.small : page.page, eye, right, foot), `${w} x ${h}`).toEqual([]);
    }
  });
  it('shows all four edges of a sheet that is larger than anybody can read', () => {
    for (const by of [1, 5, 20]) {
      const page: Rect = [-40, -40, 2600 * by, 1900 * by];
      const small: Rect = [-40, -40, 2390 * by, 1900 * by];
      for (const [w, h] of PANES) {
        const { eye, rail, alone } = firstView(w, h, page, small, 48);
        expect(edgesOutside(alone ? small : page, eye, rail === 'side' ? w - 48 : w, rail === 'side' ? h : h - 48), `${by} at ${w} x ${h}`).toEqual([]);
      }
    }
  });
  it.each(docs)('stays where it is when an item of %s is selected, as long as the whole sheet is in view', (_, d) => {
    const r = parseOneLine(d);
    if (!r.ok) throw new Error(r.issues[0]!.text);
    const model = buildModel(r.doc);
    const layout = layoutSheet(model);
    const page = pageOf(model, layout);
    const boxes = [
      ...Object.values(layout.nodes).map((n) => [n.id, n.box] as const),
      ...layout.groups.map((g) => [g.id, g.rect] as const),
      ...layout.wires.map((w) => [w.edge, wireBox(w.pts)] as const),
    ];
    for (const [w, h] of [...PANES, [390, 260], [300, 300]] as const) {
      const { eye, rail } = firstView(w, h, page.page, page.small, 48);
      const [right, foot] = rail === 'side' ? [w - 48, h] : [w, h - 48];
      expect(
        boxes.filter(([, b]) => slideTo(eye, b, right, foot) !== eye).map(([id]) => id),
        `${w} x ${h}`,
      ).toEqual([]);
    }
  });
  it('slides to an item that is out of view, no further than that needs, and at the same scale', () => {
    const eye: Eye = { k: 2, x: -100, y: 0 };
    expect(slideTo(eye, [60, 20, 40, 40], 400, 400)).toBe(eye);
    // cut on the left, on the right and below; the other direction does not move
    expect(slideTo(eye, [40, 20, 40, 40], 400, 400)).toEqual({ k: 2, x: -32, y: 0 });
    expect(slideTo(eye, [240, 20, 40, 40], 400, 400)).toEqual({ k: 2, x: -208, y: 0 });
    expect(slideTo(eye, [60, 190, 40, 40], 400, 400)).toEqual({ k: 2, x: -100, y: -108 });
    // a bus that is wider than the pane and fills it
    expect(slideTo(eye, [0, 20, 900, 4], 400, 400)).toBe(eye);
  });
  it('writes N.O. beside every normally open device, for near and for far', () => {
    for (const id of ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room']) {
      const doc = load(id);
      const open = doc.nodes.filter((n) => SWITCHING.has(n.type) && n.normal === 'open').length;
      expect(open, id).toBeGreaterThan(0);
      const html = live(doc);
      expect(html.match(/class="ols-far ols-far-no"[^>]*>N\.O\.</g), id).toHaveLength(open);
      expect(html.match(/class="ols-rating ols-no"/g), id).toHaveLength(open);
    }
  });
});

describe('the editor', () => {
  const edit = (doc: OneLine) => renderToString(<SheetEditor doc={doc} onChange={() => undefined} />);
  it.each(['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'])('opens %s without positions', (name) => {
    const doc = load(name);
    expect(edit(doc).match(/data-id="/g)!.length).toBe(doc.nodes.length);
  });
  it('says "checked" only of readings that somebody was asked about', () => {
    const d = load('server-room');
    const read = (confidence: number): OneLine => ({ ...d, nodes: d.nodes.map((n) => ({ ...n, source: { confidence } })) });
    expect(edit(read(0.95))).toContain('No uncertain readings');
    expect(edit(read(0.95))).not.toContain('All readings checked');
    expect(edit(read(0.5))).toContain(`${d.nodes.length} readings to check`);
  });
  it('opens a one-line with one item', () => expect(edit(alone).includes('data-id="U"')).toBe(true));
});
