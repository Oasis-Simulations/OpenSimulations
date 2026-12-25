import { UPS_HOLD_S } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { banksOf, connected, maybeBeside, type Bank } from './batteries';
import { shortTag, sideOf, stateHead, type Shown } from './head';
import { cells, figure, Hmi, inverter, rectifier, thyristors, UI } from './hmi';

export type Mode = 'inverter' | 'battery' | 'bypass' | 'off';
export interface UpsReading {
  tag: string;
  mode: Mode;
  /** energized terminals */
  input: boolean;
  /** the input has a supply, and not only the output of this UPS come round through a closed bypass; null when nobody knows */
  supply: boolean | null;
  /** seconds until a returned input is trusted. 0: trusted, and another UPS on the same generator goes first. */
  proof: number;
  /** 0..100, how much of the load the input has taken over from the battery */
  walk: number;
  bypass: boolean;
  dc: boolean;
  load: boolean;
  /** the document has a separate bypass supply */
  twoFeeds: boolean;
  /** what the inverter shares its output with: a closed bypass or another UPS. `maybe`: a device in between has a position that nobody knows. */
  parallel: 'bypass' | 'ups' | 'maybe' | null;
  /** batteries drawn behind the UPS and how many of them are connected. No battery drawn: one inside the UPS, always connected. */
  banks: number;
  banksIn: number;
  /** batteries that a feed does not know, or whose breaker it does not know. They count as neither connected nor disconnected. */
  banksLost: number;
  /** 0..100, whole percent; null also when nobody can tell */
  charge: number | null;
  /** on battery only; null when nobody can tell, or when the document gives no rating or no battery time */
  minutes: number | null;
  /** null when nobody can tell the load */
  kw: number | null;
  pct: number | null;
  volts: string | null;
}
export const MODE_WORDS: Record<Mode, string> = { inverter: 'On inverter', battery: 'On battery', bypass: 'On static bypass', off: 'Output off' };

const BESIDE = { bypass: 'In parallel with the bypass', ups: 'In parallel with another UPS', maybe: 'Parallel source not known' } as const;

/** Below this many minutes the display warns that the output is about to go. */
const ENDING = 1;
/** The same without a time: this many percent of the charge. */
const ENDING_CHARGE = 10;
const ending = (r: UpsReading) => r.mode === 'battery' && (r.minutes !== null ? r.minutes < ENDING : r.charge !== null && r.charge < ENDING_CHARGE);

/** The rectifier takes power from the input. It also does so on the static bypass, where it keeps the battery charged. */
export const converting = (r: UpsReading) => r.supply === true && (r.mode === 'inverter' || r.mode === 'bypass');

/** On inverter while the battery still gives a part of the load. */
const walking = (r: UpsReading) => r.mode === 'inverter' && r.walk < 100;

/** What nobody knows about the batteries, or null when all of them are known. */
export const batteryDoubt = (r: UpsReading) => (!r.banksLost ? null : r.banksLost === r.banks ? 'Battery not known' : `${r.banksLost} of ${r.banks} batteries not known`);

/** Header of the display. `normal` is only the inverter with everything in place. */
export function upsState(r: UpsReading): { state: string; note: string | null; normal: boolean } {
  if (r.mode === 'off') return r.load ? { state: 'Inverter off', note: 'Output live from the load side', normal: false } : { state: MODE_WORDS.off, note: null, normal: false };
  const notes: string[] = [];
  if (r.pct !== null && r.pct > 100) notes.push(`Overload, ${figure(r.pct)} %`);
  if (ending(r)) notes.push('Battery nearly empty');
  if (r.mode === 'battery' && r.input)
    notes.push(
      r.supply === null
        ? 'Input supply not known'
        : !r.supply
          ? 'Input live from this UPS only'
          : r.proof > 0
            ? `Input is back, checked for ${r.proof} s more`
            : 'Input is good, waiting for its turn',
    );
  if (walking(r)) notes.push(`Load going back to the input, ${r.walk} %`);
  if (r.parallel) notes.push(BESIDE[r.parallel]);
  const doubt = batteryDoubt(r);
  if (doubt) notes.push(doubt);
  else if (!r.banksIn) notes.push('Battery disconnected');
  else if (r.banksIn < r.banks) notes.push(`${r.banksIn} of ${r.banks} batteries connected`);
  return { state: MODE_WORDS[r.mode], note: notes.slice(0, 2).join(', ') || null, normal: r.mode === 'inverter' && !notes.length };
}

/** The widest a tag may get beside a note, in units of the display. The note may begin at 43 and the tag begins at 3. */
export const TAG_BESIDE_NOTE = 37;

/** The mimic: input to output along the middle, static bypass above, battery below. */
export function drawUps(g: CanvasRenderingContext2D, W: number, H: number, r: UpsReading) {
  const s = new Hmi(g, W, H);
  const head = upsState(r);
  // Two long texts filled the line to the last bit and touched. Beside a note the tag gets a little less room here, and a gap stays.
  stateHead(s, head.note ? '' : r.tag, head.state, head.note, head.normal);
  if (head.note) s.text(shortTag(r.tag), 3, 5, 5.2, { c: head.normal ? UI.ink : UI.dark, bold: 800, max: TAG_BESIDE_NOTE });
  const main = 31;
  const by = 17.5;
  const rectifying = converting(r);
  const inverting = r.mode === 'inverter' || r.mode === 'battery';
  const doubt = batteryDoubt(r);
  const battery = !doubt && r.banksIn > 0;
  const xr = 33;
  const xd = 47;
  const xi = 61;
  s.wire(
    [
      [13, main],
      [xr, main],
    ],
    r.input,
  );
  s.wire(
    [
      [xr, main],
      [xd, main],
    ],
    rectifying || r.dc,
  );
  s.wire(
    [
      [xd, main],
      [xi, main],
    ],
    inverting || r.dc,
  );
  if (r.twoFeeds)
    s.wire(
      [
        [17, by],
        [xd, by],
      ],
      r.bypass,
    );
  else
    s.wire(
      [
        [19, main],
        [19, by],
        [xd, by],
      ],
      r.input,
    );
  s.wire(
    [
      [xd, by],
      [76, by],
      [76, main],
    ],
    r.mode === 'bypass',
  );
  s.wire(
    [
      [xi, main],
      [76, main],
    ],
    inverting,
  );
  s.wire(
    [
      [76, main],
      [87, main],
    ],
    r.load,
  );
  s.wire(
    [
      [xd, main],
      [xd, battery ? 43.5 : 34.6],
    ],
    r.dc || inverting,
  );
  if (!battery) {
    // the open battery breaker, or a gap with a question mark: neither joined nor apart
    if (doubt) s.text('?', xd, 37.2, 4.4, { c: UI.warn, bold: 800, align: 'center' });
    else
      s.wire(
        [
          [xd, 39.4],
          [xd - 2.6, 35.4],
        ],
        false,
      );
    s.wire(
      [
        [xd, 43.5],
        [xd, 39.4],
      ],
      false,
    );
  }
  s.block(xd, by, 12, 8.6, r.mode === 'bypass', thyristors);
  s.block(xr, main, 12, 10, rectifying, rectifier);
  s.block(xi, main, 12, 10, inverting, inverter);
  s.block(xd, 44, 12, 6.6, battery && r.dc, cells);
  s.text('Input', 3, main, 3.6, { c: r.input ? UI.ink : UI.dim });
  if (r.twoFeeds) s.text('Bypass', 3, by, 3.6, { c: r.bypass ? UI.ink : UI.dim });
  s.text('Load', 97, main, 3.6, { c: r.load ? UI.ink : UI.dim, align: 'right' });
  s.text('Static bypass', xd + 8, by - 4.2, 2.9, { c: UI.dim });
  s.text('Rectifier', xr, main + 7.4, 2.9, { c: UI.dim, align: 'center' });
  s.text('Inverter', xi, main + 7.4, 2.9, { c: UI.dim, align: 'center' });
  const does = doubt
    ? doubt
    : !battery
      ? 'Battery disconnected'
      : r.mode === 'battery' || walking(r)
        ? 'Battery, discharging'
        : rectifying && r.charge !== null && r.charge < 100
          ? 'Battery, charging'
          : 'Battery';
  s.text(does, xd + 8, 44, battery ? 2.9 : 3.3, { c: battery ? UI.dim : UI.warn });

  s.rule(50);
  const y = 54;
  s.cell('Load', r.kw === null ? null : `${figure(r.kw)} kW`, 3, y, 24);
  s.cell('Of rating', r.pct === null ? null : `${figure(r.pct)} %`, 29, y, 18);
  s.cell('Output', r.load && r.volts ? r.volts : null, 49, y, 20);
  // the time is the larger question once the battery carries the load
  if (r.minutes !== null) s.cell('Time left', r.minutes >= 60 ? 'Over 1 h' : r.minutes < 1 ? `${figure(r.minutes * 60)} s` : `${figure(r.minutes, 1)} min`, 71, y, 26);
  else {
    const timed = r.mode === 'battery';
    // a dash, so that nobody takes the charge for a time
    if (timed) s.cell('Time left', null, 71, y, 12);
    s.cell('Battery', doubt ? null : battery && r.charge !== null ? `${r.charge} %` : 'Open', timed ? 85 : 71, y, timed ? 12 : 26);
  }
  if (r.minutes !== null && r.charge !== null) s.bar(71, 63.6, 26, 1.6, r.charge / 100, UI.warn);
}

/** What the display of a UPS shows at this moment. */
export function readUps(s: SessionState, id: string, p: { tag: string; bypass: string | null; volts: string | null }): Shown<UpsReading> {
  const { plant, model, views } = s;
  const view = views[id];
  const sides = ['input', 'bypass', 'dc', 'load'].map((t) => sideOf(s, id, t));
  if (!view || sides.includes('unknown') || view.tone === 'unknown' || !view.positionKnown) return 'unknown';
  // with every supply off, a live output still has to be told
  if (!sides.includes('live')) return null;
  const [input, bypass, dc, load] = sides.map((x) => x === 'live') as [boolean, boolean, boolean, boolean];
  const state = plant.state.ups[id];
  const mode = state?.mode ?? 'off';
  const banks = banksOf(model, id);
  // one breaker that is known to be open is enough: such a battery gives nothing, however full it is and whatever else is open
  const apart = (b: Bank) => b.path.some((x) => plant.positionKnown(x) && plant.state.switches[x] !== 'closed');
  // a feed may not know a battery, or a breaker on the way to it: then nobody knows what is left either
  const lost = banks.filter((b) => !apart(b) && (views[b.id]?.tone === 'unknown' || !b.path.every((x) => plant.positionKnown(x)) || !plant.chargeKnown(b.id)));
  // the same after a gap in the feed, when it may have given power for a time that nobody knows
  const inside = !banks.length && !plant.chargeKnown(id);
  const charge = lost.length || inside ? null : plant.upsCharge(id);
  // a time that rests on a typical battery is no reading: the document has to give the rating and the battery time
  const left = mode === 'battery' && charge !== null && !plant.batteryAssumed(id) ? plant.batteryMinutes(id) : null;
  const sol = s.solution.nodes[id]!;
  const beside = (sol.terminals.load?.sources ?? []).filter((x) => x !== id);
  const own = sol.terminals.load?.sources.includes(id);
  return {
    tag: p.tag,
    mode,
    input,
    supply: input && sol.senses ? sol.senses.input : false,
    proof: Math.ceil(UPS_HOLD_S - (state?.ok ?? UPS_HOLD_S)),
    // in steps of 5, so that the glass is not drawn again for every frame; 100 only when it is all
    walk: Math.floor((state?.walk ?? 1) * 20) * 5,
    bypass,
    dc,
    load,
    twoFeeds: p.bypass !== null,
    parallel: !own ? null : beside.length ? (beside.every((x) => model.nodes.get(x)?.node.type === 'ups') ? 'ups' : 'bypass') : maybeBeside(s, id) ? 'maybe' : null,
    banks: Math.max(1, banks.length),
    banksIn: banks.length ? banks.filter((b) => !lost.includes(b) && connected(b, plant.state.switches)).length : inside ? 0 : 1,
    banksLost: inside ? 1 : lost.length,
    charge: charge === null ? null : Math.round(charge * 100),
    // tenths of a minute, then whole seconds
    minutes: left === null ? null : left < 1 ? Math.round(left * 60) / 60 : Math.round(left * 10) / 10,
    kw: view.kwKnown ? Math.round(view.kw) : null,
    pct: view.pct === null || !view.kwKnown ? null : Math.round(view.pct),
    volts: p.volts,
  };
}
