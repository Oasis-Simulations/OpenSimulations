import { amps, GEN_FAILED, kva, kw, UPS_HOLD_S, volts, type TerminalState } from '@openline3d/core';
import type { NodeView, Session } from '@openline3d/session';

type State = ReturnType<Session['getState']>;
type Field = [name: string, value: string];
type Transfer = { left: Field; right: Field; selected: 'left' | 'right' | 'neutral' };
type Display = {
  tag: string;
  instrument: string;
  status: string;
  color: string;
  note?: string;
  fields: Field[];
  scale?: number;
  transfer?: Transfer;
};

const cyan = '#69e1ff';
const mint = '#67f2bb';
const amber = '#ffca63';
const red = '#ff8073';
const gray = '#b2c1c9';
const white = '#f3faff';
const unknown = (tag: string): Display => ({ tag, instrument: '', status: 'State not known', color: gray, fields: [] });

const percent = (value: number | null) => value == null ? '-- %' : Math.round(value) + ' %';
const power = (v: NodeView): Field => ['Power', v.kwKnown ? kw(v.kw) : '-- kW'];
const current = (v: NodeView): Field => ['Current', v.loadKnown ? amps(v.amps) : '-- A'];
const load = (v: NodeView) => (v.kwKnown && v.pct != null ? Math.round(v.pct) : undefined);
const uncertain = (v: NodeView) => !v || !v.positionKnown || v.stale || v.tone === 'unknown' || !!v.conflict;
const sec = (value: number) => Number(value.toFixed(1)) + ' s';

/** A live terminal with no documented voltage has no numeric reading. The engine meter uses a 480 V reference. */
function voltage(s: State, t?: TerminalState): string {
  if (!t || t.unknown) return '-- V';
  if (!t.live) return '0 V';
  if (!t.v) return '-- V';
  const source = t.sources.length === 1 && t.sources[0];
  if (source && s.plant.state.generators[source]) {
    if (uncertain(s.views[source]) || s.plant.state.doubt?.generators[source]) return '-- V';
    const measured = t.v * s.plant.state.generators[source].v / 480;
    return measured > 0 && measured < 1 ? '<1 V' : volts(measured);
  }
  return volts(t.v);
}

function generator(s: State, v: NodeView): Display {
  const g = s.plant.state.generators[v.id];
  const status = {
    auto_standby: 'Standby', off: 'Stopped', start_delay: 'Start delay', cranking: 'Cranking',
    rest: 'Waiting to retry', warming: 'Warming up', syncing: 'Synchronizing', cooldown: 'Cooling down',
    running_unloaded: 'Running', on_bus: v.kwKnown && v.kw > 0 ? 'On load' : 'Running',
    fail_to_start: 'Failed to start', shutdown_alarm: 'Shutdown', e_stop: 'Emergency stop',
  }[g.state];
  const fuel = s.plant.fuelKnown(v.id) ? Math.round(g.fuelPct) : null;
  const timer = g.timer > 0 ? sec(g.timer) : '';
  const note = g.shutdownCause || (v.reverse && 'Output backfed') || (g.closeRefused && 'Close blocked') || (v.stranded && 'Cannot take load') ||
    v.shut[0] || (g.mode === 'manual' && 'Not in auto') || (g.state === 'cranking' && 'Attempt ' + g.attempts) ||
    (g.startSignal && 'Start signal') || (g.speed > 0 && (g.state === 'off' || g.state === 'auto_standby') && 'Slowing down');
  return {
    tag: v.tag, instrument: 'GEN / ' + g.mode.toUpperCase(), status,
    color: GEN_FAILED.includes(g.state) ? red : g.mode === 'manual' || v.shut.length || g.closeRefused ? amber : cyan,
    note: [note, timer].filter(Boolean).join('   '),
    fields: [
      ['Speed', Math.round(g.rpm) + ' rpm'], ['Frequency', g.hz.toFixed(1) + ' Hz'],
      ['Output', voltage(s, s.solution.nodes[v.id].terminals.out)],
      power(v), ['Fuel', percent(fuel)], ['Battery', g.battV.toFixed(1) + ' V'],
      ['Oil', Math.round(g.oilPsi) + ' psi'], ['Coolant', Math.round(g.coolantC) + ' °C'], ['Hours', g.hours.toFixed(1) + ' h'],
    ],
  };
}

function transfer(s: State, v: NodeView): Display | null {
  const id = v.id;
  const a = v.type === 'ats' ? s.plant.state.ats[id] : undefined;
  const t = s.solution.nodes[id].terminals;
  const left = a ? t.normal : t.s1;
  const right = a ? t.emergency : t.s2;
  const reserve = !left.live && !right.live;
  // Assume the transfer controller has three minutes of reserve after both sources disappear.
  if (reserve && (!a || s.plant.atsUnpoweredSeconds(id) >= 180)) return null;
  const position = a?.position ?? s.plant.state.sts[id];
  const selected = position === 'neutral' ? 'neutral' : position === 'normal' || position === 's1' ? 'left' : 'right';
  const status = { neutral: 'In transfer', normal: 'On normal', emergency: 'On emergency', s1: 'On source 1', s2: 'On source 2' }[position];
  const timer = a?.timer;
  const action = timer && { TDES: 'Engine start', TDNE: 'To emergency', TDEN: 'To normal', TDEC: 'Release engine', XFER: 'Moving' }[timer.name];
  const present = (end: string) => s.model.links.some(l => l.b === id + '#' + end);
  const first = a ? 'normal' : 's1';
  const second = a ? 'emergency' : 's2';
  const missingSource = !a && ((!left.live && present(first)) || (!right.live && present(second)));
  const note = [
    missingSource && (!left.live ? 'Source 1 lost' : 'Source 2 lost'),
    reserve && 'On reserve', a?.startSignal && 'Start signal', timer && action + ' ' + sec(timer.remaining),
    !reserve && !timer && !t.load.live && 'No output', v.loadBackfed && 'Output backfed',
  ].filter(Boolean).join('   ');
  return {
    tag: v.tag, instrument: a ? 'ATS / ' + a.mode.toUpperCase() : 'STS', status,
    color: reserve || missingSource || a?.mode === 'manual' || a?.position === 'emergency' || !t.load.live ? amber : cyan,
    note,
    transfer: {
      left: [a ? 'Normal' : 'Source 1', left.live || present(first) ? voltage(s, left) : '-- V'],
      right: [a ? 'Emergency' : 'Source 2', right.live || present(second) ? voltage(s, right) : '-- V'],
      selected,
    },
    fields: [['Output', voltage(s, t.load)], power(v), current(v)],
  };
}

/** Follow just the DC wiring to suppress battery readings across an uncertain breaker.
 * The solver's DC source list tells us which batteries are actually connected. */
function batteryLink(s: State, id: string, fromUps: boolean) {
  const { model, views } = s;
  const edges = fromUps ? model.incoming : model.outgoing;
  const next = new Set([id]);
  let connected: string | undefined;
  let missing = false;
  for (const key of next) {
    for (const edge of edges.get(key) ?? []) {
      if (fromUps && key === id && !model.links.some(l => l.edge === edge && l.b === id + '#dc')) continue;
      const other = fromUps ? edge.from : edge.to;
      const v = views[other];
      if (!v || next.has(other)) continue;
      if (uncertain(v)) {
        missing = true;
      } else if (v.type === (fromUps ? 'battery' : 'ups')) {
        const dc = s.solution.nodes[fromUps ? id : other].terminals.dc;
        if (dc.unknown) missing = true;
        else if (dc.sources.includes(fromUps ? other : id)) connected = other;
      } else if (v.type === 'bus' || v.position === 'closed') next.add(other);
    }
  }
  return { connected, missing };
}

function ups(s: State, v: NodeView): Display | null {
  const { id } = v;
  const u = s.plant.state.ups[id];
  const { terminals: t, senses } = s.solution.nodes[id];
  if (!t.input.live && !t.bypass.live && !t.dc.live) return null;
  const known = s.plant.chargeKnown(id) && !batteryLink(s, id, true).missing && !t.dc.unknown;
  const fraction = known ? s.plant.upsCharge(id) : null;
  const charge = fraction == null ? null : fraction * 100;
  const minutes = charge == null ? null : s.plant.batteryMinutes(id);
  const status = { inverter: 'On inverter', bypass: 'On bypass', battery: 'On battery', off: t.load.live ? 'Inverter off' : 'Output off' }[u.mode];
  let note = '';
  if (v.loadBackfed || (u.mode === 'off' && t.load.live)) note = 'Output live from load side';
  else if (s.solution.findings.some(f => f.code === 'inverter-parallel' && f.ids.includes(id))) note = 'Parallel supply';
  else if (v.kwKnown && v.pct != null && v.pct > 100) note = 'Overload';
  else if (!known) note = 'Battery not known';
  else if (charge === null) note = 'Battery disconnected';
  else if (u.mode === 'battery') {
    if (minutes != null && minutes < 1) note = 'Battery nearly empty';
    else if (senses?.input && u.ok < UPS_HOLD_S) note = 'Checking input   ' + sec(UPS_HOLD_S - u.ok);
    else if (t.input.live && senses?.input === false) note = 'Input fed by this UPS';
  } else if (u.mode === 'inverter' && u.walk < 1) note = 'Input taking ' + percent(100 * u.walk) + ' of load';
  return {
    tag: v.tag, instrument: 'UPS', status, note,
    color: v.alert === 'critical' ? red : note || u.mode !== 'inverter' ? amber : mint,
    scale: charge == null ? undefined : Math.round(charge),
    fields: [
      ['Battery', percent(charge)], ['Runtime', minutes == null ? '-- min' : minutes.toFixed(1) + ' min'], ['Load', percent(load(v) ?? null)],
      ['Output', voltage(s, t.load)], power(v), current(v),
    ],
  };
}

function battery(s: State, v: NodeView): Display {
  const { connected, missing } = batteryLink(s, v.id, false);
  if (missing) return unknown(v.tag);
  const u = connected && s.plant.state.ups[connected];
  const soc = s.plant.chargeKnown(v.id) ? s.plant.state.soc[v.id] : null;
  const charge = soc == null ? null : Math.round(100 * soc);
  let status = 'Connected';
  if (!connected || !u) status = 'Not connected';
  else if (soc == null) status = 'Charge not known';
  else if (u.mode === 'battery' || (u.mode === 'inverter' && u.walk < 1)) status = 'Discharging';
  else if (soc === 1) status = 'Fully charged';
  else {
    const drawing = s.plant.electrical();
    if (drawing.chargeKw?.[connected] && !drawing.drawUnsure?.includes(connected)) status = 'Charging';
  }
  return {
    tag: v.tag, instrument: 'BATTERY', status, color: charge == null || !u || charge < 10 ? amber : mint,
    scale: charge ?? undefined, note: v.lineState === 'live' ? 'Terminals live' : '',
    fields: [['Charge', percent(charge)], ['UPS', connected ? s.views[connected].tag : '--']],
  };
}

function meter(s: State, v: NodeView, kind: string): Display | null {
  const n = s.model.nodes.get(v.id)!;
  const mv = kind === 'mv-switchgear' || (n.assembly && s.model.assemblies.get(n.assembly)?.kind === 'mv-switchgear');
  if (v.position === 'racked-out' || (!mv && v.tone === 'dead')) return null;
  const { terminals: t, kva: apparent } = s.solution.nodes[v.id];
  const scale = load(v);
  const panel = v.type === 'pdu' || v.type === 'transformer';
  const machine = v.type === 'load' && ['pump', 'motor', 'chiller', 'crah'].includes(n.node.load ?? '');
  const instrument = (n.node.load === 'generic' ? 'load' : n.node.load ?? v.type).replaceAll('-', ' ').toUpperCase();
  const status = v.position ? v.position.toUpperCase() : v.reverse ? 'Backfeed' : v.tone === 'dead' ? 'No supply'
    : machine && v.kwKnown ? (v.kw > 0 ? 'Running' : 'No load') : 'Supplied';
  const color = v.position === 'closed' ? red : v.position === 'open' ? mint : v.position === 'tripped' || v.alert || v.reverse ? amber : cyan;
  const supply = t.line ?? t.bus ?? t.out ?? Object.values(t).find(end => end.live);
  const outputKnown = v.type !== 'pdu' || !!n.rating.vSecondary;
  const fields: Field[] = [
    power(v), outputKnown ? current(v) : ['Current', '-- A'],
    [panel ? 'Input' : 'Line', voltage(s, supply)],
    panel || v.position ? ['Output', outputKnown ? voltage(s, t.load) : '-- V'] : ['Apparent', v.kwKnown ? kva(apparent) : '-- kVA'],
  ];
  const note = v.loadBackfed ? 'Load side backfed' : v.closeRefused ? 'Close blocked' : scale != null ? percent(scale) + ' of rating' : '';
  return { tag: v.tag, instrument, status, color, note, fields, scale };
}

export function read(s: State, id: string, kind: string): Display | null {
  if (!s.model.nodes.has(id) && !s.model.assemblies.has(id)) return null;
  const group = s.groups[id];
  if (group) {
    const a = s.model.assemblies.get(id)!;
    if (s.external[id]?.stale || s.external[id]?.state === 'unknown' || group.unknown || group.tone === 'unknown'
      || [...a.buses, ...a.devices].some(key => uncertain(s.views[key]))) return unknown(group.tag);
    if (group.tone === 'dead' && a.kind !== 'mv-switchgear') return null;
    return {
      tag: group.tag, instrument: 'LINEUP', color: group.alert ? amber : cyan,
      status: group.tone === 'split' ? 'Partial supply' : group.tone === 'dead' ? 'No supply' : group.tone === 'backfeed' ? 'Backfeed' : 'Supplied',
      fields: [['Live terminals', String(group.live)], ['Total', String(group.total)]],
    };
  }
  const v = s.views[id];
  if (!v) return null;
  const doubt = s.plant.state.doubt;
  if (uncertain(v) || doubt?.generators[id] || doubt?.ats[id] || doubt?.ups[id] || doubt?.sts[id]) return unknown(v.tag);
  if (Object.entries(s.solution.nodes[id].terminals).some(([name, t]) => t.unknown && name !== 'dc')) return unknown(v.tag);
  switch (v.type) {
    case 'generator': return generator(s, v);
    case 'ats':
    case 'sts': return transfer(s, v);
    case 'ups': return ups(s, v);
    case 'battery': return battery(s, v);
    default: return meter(s, v, kind);
  }
}

/** Includes each visible value, even the meters and timers that change without a new network solution. */
export function screenKey(state: State, id: string, kind: string): string {
  return JSON.stringify(read(state, id, kind));
}

/** Paint an opaque LCD. Respect the caller's transform so this also works inside a texture atlas. */
export function paintDisplay(ctx: CanvasRenderingContext2D, width: number, height: number, state: State, id: string, kind: string): void {
  const panel = read(state, id, kind);
  const w = width;
  const h = height;
  const rect = (x: number, y: number, dx: number, dy: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, dx, dy);
  };
  const text = (word: string, x: number, y: number, size: number, space: number, color: string, align: CanvasTextAlign = 'center', mono = false) => {
    ctx.fillStyle = color;
    ctx.font = mono ? '500 ' + size + 'px "IBM Plex Mono", monospace' : '600 ' + size + 'px "IBM Plex Sans Condensed", sans-serif';
    ctx.textAlign = align;
    ctx.fillText(word, x, y, space);
  };
  ctx.save();
  ctx.textBaseline = 'middle';
  rect(0, 0, w, h, panel ? '#061924' : '#0e191d');
  if (!panel) {
    ctx.restore();
    return;
  }

  const { tag, status, instrument, color, note, fields, scale, transfer } = panel;
  const wide = w > 2.6 * h && fields.length > 0 && !transfer;
  const left = wide ? w * .42 : w;
  const band = wide ? .25 * h : .15 * h;
  rect(0, 0, left, band, '#123444');
  rect(0, 0, left * .016, band, color);
  text(tag, left * .045, band / 2, band * .69, left * .53, white, 'left', true);
  if (instrument) text(instrument, left * .964, band / 2, band * .62, left * .34, color, 'right');
  if (!fields.length) {
    text(status, w * .5, h * .54, h * .18, w * .92, gray);
    ctx.restore();
    return;
  }

  const head = wide ? h : transfer ? h * .405 : fields.length > 6 ? h * .365 : h * .415;
  const space = head - band;
  const size = Math.min(space * (note ? .51 : .72), left * .18);
  text(status, left / 2, band + space * (note ? .32 : .45), size, left * .92, color);
  if (note) text(note, left / 2, band + space * .73, space * .34, left * .93, white);

  // A segmented gauge is only present when the percentage itself is known.
  if (scale != null) {
    const step = left * .92 / 32;
    for (let i = 0; i < 32; i++) {
      const ink = i < Math.round(scale * .32) ? (scale > 100 ? red : color) : '#284352';
      rect(left * .04 + i * step, head - space * .075, step * .86, space * .075, ink);
    }
  }

  let top = wide ? 0 : head;
  if (transfer) {
    const { left: a, right: b, selected } = transfer;
    const center = h * .555;
    const dot = Math.min(w, h) * .024;
    const terminal = (x: number, y: number, ink: string) => {
      ctx.beginPath();
      ctx.arc(x, y, dot, 0, 2 * Math.PI);
      ctx.fillStyle = ink;
      ctx.fill();
    };
    for (const [label, value, side] of [[...a, 'left'], [...b, 'right']]) {
      const x = w * (side === 'left' ? .18 : .82);
      const ink = side === selected ? color : gray;
      text(label.toUpperCase(), x, center - h * .075, h * .087, w * .30, ink);
      text(value, x, center + h * .046, h * .114, w * .30, white, 'center', true);
      terminal(w * (side === 'left' ? .398 : .602), center - h * .073, ink);
    }
    const pivot = center + .074 * h;
    ctx.strokeStyle = color;
    ctx.lineWidth = dot * .85;
    ctx.beginPath();
    ctx.moveTo(w / 2, pivot);
    ctx.lineTo(w * (selected === 'left' ? .398 : selected === 'right' ? .602 : .5), center - .073 * h);
    ctx.stroke();
    terminal(w / 2, pivot, color);
    top = .702 * h;
  }

  const columns = fields.length === 4 || fields.length === 2 ? 2 : 3;
  const gridX = wide ? left : 0;
  const dx = (w - gridX) / columns;
  const dy = (h - top) / Math.ceil(fields.length / columns);
  const gap = Math.max(.8, Math.min(dx, dy) * .023);
  const labelSize = Math.min(dy * .25, dx * .16);
  const valueSize = Math.min(dy * .416, dx * .29);
  fields.forEach(([label, value], index) => {
    const x = gridX + (index % columns) * dx;
    const y = top + Math.floor(index / columns) * dy;
    rect(x + gap / 2, y + gap, dx - gap, dy - gap, '#0d2938');
    text(label.toUpperCase(), x + dx / 2, y + dy * .262, labelSize, dx * .86, '#9cbfd0');
    text(value, x + dx / 2, y + dy * .675, valueSize, dx * .87, white, 'center', true);
  });
  ctx.restore();
}
