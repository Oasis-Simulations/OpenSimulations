import type { SessionState, Side } from '@openline3d/session';
import { figure, Hmi, UI } from './hmi';
import { drawDark, drawNotKnown, shortTag, sideOf } from './head';

/**
 * How long the controller lives without a source. Its own store covers the engine start delay; the
 * module with a battery that makers offer for a slow start covers about three minutes.
 */
export const RESERVE_S = 180;
export type Supply = 'source' | 'reserve' | 'dark' | 'unknown';
/** Where the controller gets its power. `lostFor`: seconds since the last source went. */
export const controllerSupply = (normal: Side, emergency: Side, lostFor: number): Supply =>
  normal === 'live' || emergency === 'live' ? 'source' : normal === 'unknown' || emergency === 'unknown' ? 'unknown' : lostFor < RESERVE_S ? 'reserve' : 'dark';

export type Position = 'normal' | 'emergency' | 'neutral' | 'unknown';
/**
 * What is known of the switch itself. `state` false: the feed says that it does not know this item, so
 * mode, timers and engine start of the plant are guesses as well. The plant can also lose the position
 * alone, when it does not know what the switch saw.
 */
export function knownOf(s: Pick<SessionState, 'plant' | 'external' | 'views'>, id: string): { state: boolean; position: Position } {
  const state = s.external[id]?.state !== 'unknown';
  const sure = state && s.plant.positionKnown(id) && s.views[id]?.positionKnown !== false;
  return { state, position: sure ? (s.plant.state.ats[id]?.position ?? 'unknown') : 'unknown' };
}

export interface AtsReading {
  tag: string;
  /** on its battery: no source is there */
  reserve: boolean;
  position: Position;
  /** null when nobody knows the mode */
  auto: boolean | null;
  normal: Side;
  emergency: Side;
  /** volts on each source, 0 when it is dead, null when nobody knows them or the document gives no voltage */
  normalV: number | null;
  emergencyV: number | null;
  load: Side;
  timer: string | null;
  seconds: number;
  /** null when nobody can tell the load */
  kw: number | null;
  amps: number | null;
  pct: number | null;
  /** null when nobody knows whether the engine is called */
  start: boolean | null;
}
/** A source as the display writes it: 0 only on a dead one, nothing where the document has no voltage. */
export const voltsOf = (side: Side, v: number): number | null => (side === 'dead' ? 0 : side === 'live' && v > 0 ? Math.round(v) : null);
/** Current beside a load. Without a voltage in the document none can be worked out, and that is no zero. */
export const ampsOf = (v: { loadKnown: boolean; kw: number; amps: number } | undefined): number | null =>
  !v?.loadKnown || (v.kw !== 0 && v.amps === 0) ? null : Math.round(v.amps);
const STATE = { normal: 'On normal', emergency: 'On emergency', neutral: 'Transferring', unknown: 'Position not known' } as const;
/** The words at the top right of the display, one row for the switch and one more when it is in manual. */
export const headOf = (r: Pick<AtsReading, 'reserve' | 'position' | 'auto'>): string[] => [
  r.reserve ? 'No source, on battery' : STATE[r.position],
  ...(r.auto === false ? ['Manual'] : []),
];
/** Height of these words in hundredths of the width of the display, whatever they say. */
export const HEAD_SIZE = 5;
/** The tag gets what the words leave, and loses its middle before it gets small. */
function drawHead(s: Hmi, tag: string, rows: readonly string[], normal: boolean) {
  const h = rows.length > 1 ? 11.4 : 9.5;
  s.rect(0, 0, 100, h, normal ? UI.panel : UI.warn);
  const c = normal ? UI.ink : UI.dark;
  rows.forEach((t, i) => s.text(t, 97, rows.length > 1 ? 3.1 + i * 5.3 : 5, HEAD_SIZE, { c, bold: 700, align: 'right' }));
  // the font is still that of the words
  const room = 91 - Math.max(...rows.map((t) => s.g.measureText(t).width / s.u));
  let most = 24;
  while (most > 9 && s.g.measureText(shortTag(tag, most)).width / s.u > room) most--;
  s.text(shortTag(tag, most), 3, h / 2 + 0.25, HEAD_SIZE, { c, bold: 700, max: room });
}
export const TIMERS: Record<string, string> = {
  TDES: 'Engine start delay',
  TDNE: 'Delay to emergency',
  TDEN: 'Delay to normal',
  TDEC: 'Engine cooldown',
  XFER: 'Transferring',
};

/** Two sources above, the blade between them, the load below. Readings on the right. */
export function drawAts(g: CanvasRenderingContext2D, W: number, H: number, r: AtsReading) {
  const s = new Hmi(g, W, H);
  drawHead(s, r.tag, headOf(r), r.position === 'normal' && r.auto === true && !r.reserve);
  /** a run that nobody knows is broken up: neither the thick live one nor the thin dead one */
  const wire = (pts: readonly (readonly [number, number])[], side: Side) => {
    if (side === 'unknown') g.setLineDash([1.4 * s.u, 1.6 * s.u]);
    s.wire(pts, side === 'live');
    g.setLineDash([]);
  };
  const L = 13;
  const R = 43;
  const M = 28;
  for (const [x, name, side, v] of [
    [L, 'Normal', r.normal, r.normalV],
    [R, 'Emergency', r.emergency, r.emergencyV],
  ] as const) {
    const c = side === 'live' ? UI.ink : UI.dim;
    s.text(name, x, 14.4, 3.8, { c, align: 'center' });
    s.text(side === 'unknown' ? 'not known' : v === null ? '-- V' : `${figure(v)} V`, x, 19.2, 4.4, { c, align: 'center', bold: 700 });
    wire(
      [
        [x, 23],
        [x, 31],
      ],
      side,
    );
  }
  const live = r.load === 'live';
  // no blade at all when nobody knows which side it is on
  const tip = ({ normal: [L + 0.6, 31.5], emergency: [R - 0.6, 31.5], neutral: [M, 27.5], unknown: null } as const)[r.position];
  if (tip) wire([[M, 41], tip], r.load);
  wire(
    [
      [M, 41],
      [M, 46],
    ],
    r.load,
  );
  for (const [x, y, on] of [
    [L, 31.5, r.normal === 'live'],
    [R, 31.5, r.emergency === 'live'],
    [M, 41, live],
  ] as const) {
    g.fillStyle = on ? UI.live : UI.dim;
    g.beginPath();
    g.arc(x * s.u, y * s.u, 1.25 * s.u, 0, Math.PI * 2);
    g.fill();
  }
  s.text(r.load === 'unknown' ? 'Load not known' : 'Load', M, 50, 3.8, { c: live ? UI.ink : UI.dim, align: 'center' });

  s.rect(57.5, 13, 0.28, 38, UI.rule);
  s.cell('Load', `${r.kw === null ? '--' : figure(r.kw)} kW`, 61, 14.5, 36, 5.6);
  s.cell('Current', `${r.amps === null ? '--' : figure(r.amps)} A${r.pct === null ? '' : `, ${figure(r.pct)} %`}`, 61, 26.5, 36, 5.6);
  if (r.timer) s.cell(r.timer, `${figure(r.seconds)} s`, 61, 38.5, 36, 5.6);
  else s.cell('Engine start', r.start === null ? 'Not known' : r.start ? 'Called' : 'Not called', 61, 38.5, 36, 5.6);
}

/** The controller of a transfer switch: its mimic with a supply, nothing without one. */
export function readAts(s: SessionState, id: string): AtsReading | 'dark' | 'unknown' {
  const view = s.views[id];
  const a = s.plant.state.ats[id];
  const { state, position } = knownOf(s, id);
  const [normal, emergency, load] = (['normal', 'emergency', 'load'] as const).map((t) => sideOf(s, id, t)) as [Side, Side, Side];
  const supply = controllerSupply(normal, emergency, s.plant.atsUnpoweredSeconds(id));
  if (supply === 'dark' || supply === 'unknown') return supply;
  // a controller whose position is a guess has timers and an engine call that are guesses too; its mode was set by a person
  const sure = position !== 'unknown';
  const ends = s.solution.nodes[id]!.terminals;
  const amps = ampsOf(view);
  return {
    tag: s.model.nodes.get(id)!.tag,
    reserve: supply === 'reserve',
    position,
    auto: state ? a?.mode !== 'manual' : null,
    normal,
    emergency,
    normalV: voltsOf(normal, ends.normal?.v ?? 0),
    emergencyV: voltsOf(emergency, ends.emergency?.v ?? 0),
    load,
    timer: sure && a?.timer ? (TIMERS[a.timer.name] ?? a.timer.name) : null,
    seconds: sure ? Math.ceil(a?.timer?.remaining ?? 0) : 0,
    kw: view?.kwKnown ? Math.round(view.kw) : null,
    amps,
    // a share of a rating in amperes, so without a current there is none
    pct: amps === null || view?.pct == null ? null : Math.round(view.pct),
    start: sure ? !!a?.startSignal : null,
  };
}
export function paintAts(g: CanvasRenderingContext2D, W: number, H: number, r: ReturnType<typeof readAts>, tag: string) {
  if (r === 'dark') drawDark(g, W, H);
  else if (r === 'unknown') drawNotKnown(g, W, H, tag);
  else drawAts(g, W, H, r);
}
