/**
 * The one-line sheet on its own, for its builders and for the checks.
 *
 * ?sample=data-hall-2n  which sample
 * &times=4              that many copies side by side, to try a large sheet
 * &edit=1               the editor, on a page picture made from the sample
 * &do=switch.set:52-M-A:open;utility.set:UTIL-A:false   commands, then
 * &t=12                 seconds to run after them
 * &select=52-M-A        select an item
 * &zoom=2&at=UPS-A      zoom factor over fit, and the item to put in the middle
 * &feed=1               a made-up live feed with badges
 * &operate=1            a click on a selected breaker works it
 * &hold=1               stop the clock (still pictures)
 * &hud=0                picture only
 */
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { buildModel, parseOneLine, type Command, type ExternalStates, type OneLine } from '@openline3d/core';
import { layoutSheet, withPositions } from '@openline3d/layout';
import { createSession, SessionProvider, startClock } from '@openline3d/session';
import { SheetEditor, SheetView } from '@openline3d/sheet';

// the studio ships the drawing font; use it here when it is installed
const fonts = import.meta.glob<string>('../../studio/node_modules/@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-{400,600}-normal.woff2', {
  eager: true,
  query: '?url',
  import: 'default',
});
const faces = Object.entries(fonts).map(([k, url]) => new FontFace('IBM Plex Sans Condensed', `url(${url})`, { weight: k.includes('-600-') ? '600' : '400' }));
for (const f of faces) document.fonts.add(f);

const files = import.meta.glob<{ default: unknown }>('../../../samples/*.json', { eager: true });
const samples = new Map<string, OneLine>();
for (const f of Object.values(files)) {
  const r = parseOneLine(f.default);
  if (r.ok) samples.set(r.doc.id, r.doc);
}
const q = new URLSearchParams(location.search);
const doc = repeat(samples.get(q.get('sample') ?? 'data-hall-2n')!, Number(q.get('times') ?? 1));

function repeat(d: OneLine, times: number): OneLine {
  if (times < 2) return d;
  const copies = Array.from({ length: times }, (_, i) => (id: string) => `${id}.${i + 1}`);
  return {
    ...d,
    nodes: copies.flatMap((x) => d.nodes.map((n) => ({ ...n, id: x(n.id), tag: x(n.tag ?? n.id), ...(n.in ? { in: x(n.in) } : {}) }))),
    edges: copies.flatMap((x) => d.edges.map((e) => ({ ...e, id: x(e.id), from: x(e.from), to: x(e.to) }))),
    assemblies: copies.flatMap((x) => d.assemblies.map((a) => ({ ...a, id: x(a.id) }))),
    interlocks: [],
    automation: [],
    procedures: [],
  };
}

function run() {
  const session = createSession(doc);
  const st = session.getState();
  for (const c of (q.get('do') ?? '').split(';').filter(Boolean)) {
    const [cmd, id, value] = c.split(':') as [string, string, string?];
    const arg = cmd === 'utility.set' ? { on: value !== 'false' } : cmd === 'load.set' ? { kw: Number(value) } : value === undefined ? {} : { to: value };
    const r = st.apply({ cmd, id, ...arg } as Command);
    if (!r.ok) console.error(`${c}: ${r.reason}`);
  }
  if (q.get('t')) st.advance(Number(q.get('t')));
  if (q.get('feed')) {
    const ids = [...st.model.nodes.values()].filter((n) => n.node.type === 'breaker').map((n) => n.node.id);
    const feed: ExternalStates = {
      [ids[1]!]: { lockCount: 3, label: 'JOB 4471', color: '#2368c4' },
      [ids[2]!]: { lockCount: 12, position: 'racked-out', label: 'ZONE 4' },
      [ids[4]!]: { state: 'unknown' },
      [ids[5]!]: { state: 'dead' },
    };
    st.feed(feed);
  }
  if (q.get('select')) st.select(q.get('select'));
  return session;
}

/** What an importer hands over: positions in points of a page, a picture of that page, and doubts. */
function imported(): { doc: OneLine; underlay: { url: string; w: number; h: number } } {
  const model = buildModel(doc);
  const s = layoutSheet(model);
  const k = 0.6;
  const placed = withPositions(doc, s);
  let art = '';
  for (const w of s.wires) art += `<polyline points="${w.pts.map((p) => p.join(',')).join(' ')}"/>`;
  for (const n of Object.values(s.nodes)) {
    art += `<rect x="${n.box[0]}" y="${n.box[1]}" width="${n.box[2]}" height="${n.box[3]}"/>`;
    n.label.lines.forEach((l, i) => (art += `<text x="${n.label.x}" y="${n.label.y + 12 * i}" text-anchor="${n.label.anchor}">${l}</text>`));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.w} ${s.h}" width="${s.w}" height="${s.h}"><rect width="100%" height="100%" fill="#fffdf6"/><g fill="none" stroke="#333" stroke-width="1.2" font-size="10" font-family="sans-serif">${art.replaceAll('<text', '<text fill="#333" stroke="none"')}</g></svg>`;
  return {
    doc: {
      ...placed,
      origin: { kind: 'import', file: 'E-601.pdf', tool: 'sample' },
      nodes: placed.nodes.map((n, i) => ({
        ...n,
        pos: { x: n.pos!.x * k, y: n.pos!.y * k },
        ...(n.bar ? { bar: { ...n.bar, half: n.bar.half * k } } : {}),
        source: { page: 1, confidence: i % 11 === 3 ? 0.42 : i % 17 === 5 ? 0.61 : 0.94, text: n.tag ?? n.id },
      })),
    },
    underlay: { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, w: s.w * k, h: s.h * k },
  };
}

function Ready() {
  useEffect(() => {
    let id = 0;
    void Promise.all(faces.map((f) => f.load().catch(() => null))).then(() => {
      let n = 0;
      id = requestAnimationFrame(function tick() {
        if (++n < 4) id = requestAnimationFrame(tick);
        else Object.assign(window, { __ready: true });
      });
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return null;
}

function Live() {
  const session = useMemo(run, []);
  useEffect(() => {
    Object.assign(window, { __session: session });
    if (q.get('hold') !== '1') return startClock(session);
  }, [session]);
  const zoom = Number(q.get('zoom') ?? 1);
  useEffect(() => {
    if (zoom === 1 && !q.get('at')) return;
    // the same path a person takes: the wheel over the item
    const id = setTimeout(() => {
      const host = document.querySelector<HTMLElement>('.ols')!;
      const el = q.get('at') ? host.querySelector(`[data-id="${q.get('at')}"]`) : host;
      const r = el!.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      host.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(zoom) / 0.01, ctrlKey: true, clientX: x, clientY: y, cancelable: true }));
    }, 60);
    return () => clearTimeout(id);
  }, [zoom]);
  return (
    <SessionProvider session={session}>
      <SheetView operate={q.get('operate') === '1'} controls={q.get('hud') !== '0'} motion={q.get('hold') !== '1'} style={{ height: '100%' }} />
      <Ready />
    </SessionProvider>
  );
}

function Edit() {
  const start = useMemo(imported, []);
  const [d, setD] = useState(start.doc);
  return (
    <>
      <SheetEditor
        doc={d}
        onChange={(next) => {
          Object.assign(window, { __doc: next });
          setD(next);
        }}
        underlay={start.underlay}
      />
      <Ready />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode>{q.get('edit') === '1' ? <Edit /> : <Live />}</StrictMode>);
