/** Displays of distribution units, panels, transformers, machines and load boxes. */
import { amps, kw as kwText, volts } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { NodeView, SessionState, Side } from '@openline3d/session';
import { drawDark, drawNotKnown, shortTag, sideOf, stateHead } from './head';
import { figure, Hmi, UI, windings } from './hmi';

type G = CanvasRenderingContext2D;
type Load = { kw: number | null; amps: number | null; pct: number | null };
const whole = (v: number | null | undefined) => (v == null ? null : Math.round(v));
const loadOf = (v: NodeView): Load => (v.loadKnown ? { kw: whole(v.kw), amps: whole(v.amps), pct: whole(v.pct) } : { kw: null, amps: null, pct: null });
const show = (v: number | null, unit: string) => (v === null ? null : `${figure(v)} ${unit}`);

// ---------------------------------------------------------------- distribution unit

export interface PduReading extends Load {
  tag: string;
  primary: string | null;
  secondary: string | null;
  backfed: boolean;
}
/** The monitor takes its supply from the output side of the transformer. */
export function readPdu(s: SessionState, id: string): PduReading | null | 'unknown' {
  const v = s.views[id]!;
  const n = s.model.nodes.get(id)!;
  const [line, load] = [sideOf(s, id, 'line'), sideOf(s, id, 'load')];
  if (line === 'unknown' || load === 'unknown' || v.tone === 'unknown') return 'unknown';
  if (load !== 'live') return null;
  const { rating } = n.node;
  const input = rating?.v ?? n.vLine;
  const read = loadOf(v);
  return {
    ...read,
    tag: n.tag,
    primary: input > 0 ? volts(input) : null,
    secondary: rating?.vSecondary ? volts(rating.vSecondary) : null,
    // amperes of the output side, so without the voltage of that side there are none
    amps: rating?.vSecondary ? read.amps : null,
    backfed: line === 'dead',
  };
}
export function drawPdu(g: G, W: number, H: number, r: PduReading) {
  const s = new Hmi(g, W, H);
  const over = r.pct !== null && r.pct > 100;
  stateHead(s, r.tag, r.backfed ? 'Live from the load side' : over ? 'Overload' : 'Supplying load', null, !over && !r.backfed);
  s.wire(
    [
      [30, 19],
      [70, 19],
    ],
    true,
  );
  s.block(50, 19, 13, 11, true, windings);
  s.text(r.primary ?? '-', 4, 19, 6, { bold: 700, max: 25 });
  s.text(r.secondary ?? '-', 96, 19, 6, { bold: 700, align: 'right', max: 25 });
  s.rule(28.5);
  s.cell('Load', show(r.kw, 'kW'), 4, 33.5, 44, 7.4);
  s.cell('Output current', show(r.amps, 'A'), 53, 33.5, 44, 7.4);
  share(s, 'Of rating', r.pct, 50);
}
function share(s: Hmi, label: string, pct: number | null, y: number) {
  s.text(label, 4, y, 3.8, { c: UI.dim });
  s.text(show(pct, '%') ?? '-', 96, y, 5.4, { bold: 700, align: 'right' });
  if (pct !== null) s.bar(4, y + 4.5, 92, 4, pct / 100, pct > 100 ? UI.warn : UI.live);
}

// ---------------------------------------------------------------- panel at the rack rows

export interface RppReading extends Load {
  tag: string;
  volts: string | null;
  rating: string | null;
}
export function readRpp(s: SessionState, id: string): RppReading | null | 'unknown' {
  const v = s.views[id]!;
  const n = s.model.nodes.get(id)!;
  const bus = v.tone === 'unknown' ? 'unknown' : sideOf(s, id, 'bus');
  if (bus !== 'live') return bus === 'dead' ? null : 'unknown';
  const level = n.node.rating?.v ?? n.vLine;
  return { ...loadOf(v), tag: n.tag, volts: level > 0 ? volts(level) : null, rating: n.node.rating?.a ? amps(n.node.rating.a) : null };
}
export function drawRpp(g: G, W: number, H: number, r: RppReading) {
  const s = new Hmi(g, W, H);
  const over = r.pct !== null && r.pct > 100;
  s.head(shortTag(r.tag), over ? 'Overload' : 'Supplying load', !over);
  s.cell('Load', show(r.kw, 'kW'), 4, 14.5, 30, 7.2);
  s.cell('Current', show(r.amps, 'A'), 38, 14.5, 28, 7.2);
  s.cell('Voltage', r.volts, 70, 14.5, 27, 7.2);
  share(s, r.rating ? `Of ${r.rating} rating` : 'Of rating', r.pct, 34);
}

// ---------------------------------------------------------------- dry transformer

export interface DryReading {
  pct: number | null;
  amps: number | null;
}
/** Control power comes from the secondary side, and the current is the one that leaves there. */
export function readDry(s: SessionState, id: string): DryReading | null | 'unknown' {
  const v = s.views[id]!;
  if (v.loadState !== 'live') return v.loadState === 'unknown' ? 'unknown' : null;
  return { pct: v.kwKnown ? whole(v.pct) : null, amps: v.loadKnown ? Math.round(v.amps) : null };
}
export function drawDry(g: G, W: number, H: number, r: DryReading) {
  g.fillStyle = '#10202a';
  g.fillRect(0, 0, W, H);
  // the fans start above the rating, so without a percent nobody knows whether they run
  const fans = r.pct === null ? null : r.pct > 100;
  const rows = [
    ['LOAD', r.pct === null ? '--' : String(r.pct), '% of self-cooled'],
    ['LV CURRENT', r.amps === null ? '--' : figure(r.amps), 'A'],
    ['FANS', fans === null ? '--' : fans ? 'ON' : 'OFF', 'AUTO'],
  ] as const;
  g.textBaseline = 'middle';
  rows.forEach(([name, value, unit], i) => {
    const y = H * (0.19 + i * 0.31);
    word(g, name, 'left', W * 0.04, y, W * 0.33, H * 0.1, LABEL, 600);
    word(g, value, 'right', W * 0.62, y, W * 0.22, H * 0.2, i === 2 && fans ? '#7be0a4' : VALUE, 700);
    word(g, unit, 'left', W * 0.66, y, W * 0.31, H * 0.09, LABEL, 600);
  });
}
const LABEL = '#8fb0c2';
const VALUE = '#eaf6ff';
function word(g: G, t: string, align: CanvasTextAlign, x: number, y: number, max: number, px: number, color: string, weight: number) {
  g.textAlign = align;
  g.fillStyle = color;
  fitText(g, t, x, y, max, px, weight, SANS);
}

// ---------------------------------------------------------------- machines and load boxes

/** Supply of a load. It follows the tone that every pane shows, so the word of a live feed counts here too. */
const supplyOfLoad = (v: NodeView): Side => (v.tone === 'dead' ? 'dead' : v.tone === 'unknown' ? 'unknown' : 'live');
/** One decimal below 100 kW, so that 11.5 kW on the plate is not 12 on the display. */
const powerOf = (kw: number) => (kw < 100 ? String(Number(kw.toFixed(1))) : kw.toFixed(0));

export interface MachineReading {
  tag: string;
  state: string;
  rows: [name: string, value: string][];
}
/** The operator panel of a pump, a chiller or an air handler. */
export function readMachine(s: SessionState, id: string): MachineReading | null | 'unknown' {
  const v = s.views[id]!;
  const supply = supplyOfLoad(v);
  if (supply !== 'live') return supply === 'dead' ? null : 'unknown';
  const n = s.model.nodes.get(id)!;
  const r = n.node.rating ?? {};
  const level = r.v ?? (n.vLine > 0 ? n.vLine : null);
  const rated = r.kw || r.kva || r.a;
  const rows: [string, string][] = [['Power', v.loadKnown ? kwText(Math.round(v.kw * 10) / 10) : rated ? 'Not known' : 'Not in the document']];
  if (level) rows.push(['Supply', `${Math.round(level)} V`]);
  const from = (s.model.incoming.get(id) ?? []).map((e) => {
    const f = s.model.nodes.get(e.from)!;
    const lineup = f.assembly ? s.model.assemblies.get(f.assembly)?.tag : undefined;
    return shortTag(lineup && lineup !== f.tag ? `${lineup}, ${f.tag}` : f.tag, 28);
  });
  if (from.length) rows.push(['Fed from', from.join(', ')]);
  return { tag: n.tag, state: !v.loadKnown ? 'Supply on' : v.kw > 0 ? 'Running' : 'No load', rows };
}
export function drawMachine(g: G, W: number, H: number, r: MachineReading) {
  g.fillStyle = '#0f1b26';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d3346';
  g.fillRect(0, 0, W, H * 0.2);
  g.textBaseline = 'middle';
  word(g, r.tag, 'left', W * 0.05, H * 0.105, W * 0.9, H * 0.13, '#eef4f8', 700);
  word(g, r.state, 'left', W * 0.05, H * 0.335, W * 0.9, H * 0.17, '#e4edf3', 700);
  const n = Math.max(3, r.rows.length);
  r.rows.forEach(([k, v], i) => {
    const y = H * (0.5 + (0.46 * (i + 0.5)) / n);
    g.fillStyle = 'rgba(160,190,210,0.22)';
    g.fillRect(W * 0.05, y - (H * 0.23) / n, W * 0.9, Math.max(1, H * 0.006));
    word(g, k, 'left', W * 0.05, y, W * 0.42, (H * 0.25) / n + H * 0.012, '#9db4c4', 400);
    word(g, v, 'right', W * 0.95, y, W * 0.5, (H * 0.25) / n + H * 0.02, '#eef4f8', 700);
  });
}

export interface BoxReading {
  title: string;
  rows: [name: string, value: string, unit: string][];
}
/** The small display of a lighting panel, a charger or a load bank. */
export function readBox(s: SessionState, id: string): BoxReading | null | 'unknown' {
  const v = s.views[id]!;
  const supply = supplyOfLoad(v);
  if (supply !== 'live') return supply === 'dead' ? null : 'unknown';
  const { load } = s.model.nodes.get(id)!.node;
  const [on, off] = load === 'lighting' ? ['LIGHTING ON', 'NO LOAD'] : load === 'load-bank' ? ['LOAD APPLIED', 'NO LOAD APPLIED'] : ['LOAD ON', 'NO LOAD'];
  return {
    title: !v.loadKnown ? 'SUPPLY ON' : v.kw > 0 ? on : off,
    rows: [
      ['LOAD', v.loadKnown ? powerOf(v.kw) : '-', 'kW'],
      ['CURRENT', v.loadKnown ? v.amps.toFixed(0) : '-', 'A'],
    ],
  };
}
export function drawBox(g: G, W: number, H: number, r: BoxReading) {
  g.fillStyle = '#0f1f29';
  g.fillRect(0, 0, W, H);
  // a flat window has room for the power alone
  const rows = W > 1.8 * H ? r.rows.slice(0, 1) : r.rows;
  const head = H * (rows.length === 1 ? 0.42 : 0.26);
  g.fillStyle = '#1d3c4d';
  g.fillRect(0, 0, W, head);
  g.textBaseline = 'middle';
  word(g, r.title, 'center', W / 2, head * 0.54, W * 0.92, head * 0.62, '#dff3ff', 700);
  const lh = (H - head) / rows.length;
  rows.forEach(([name, value, unit], i) => {
    const y = head + lh * (i + 0.5);
    word(g, name, 'left', W * 0.05, y, W * 0.36, lh * 0.44, LABEL, 600);
    word(g, value, 'right', W * 0.78, y, W * 0.34, lh * 0.78, VALUE, 700);
    word(g, unit, 'left', W * 0.81, y, W * 0.16, lh * 0.44, LABEL, 600);
  });
}

/** Paints a reading, a dark glass without supply, or the words for a state that nobody can tell. */
export const paint =
  <T>(r: T | null | 'unknown', tag: string, draw: (g: G, W: number, H: number, r: T) => void) =>
  (g: G, W: number, H: number) =>
    r === 'unknown' ? drawNotKnown(g, W, H, tag) : r === null ? drawDark(g, W, H) : draw(g, W, H, r as T);
