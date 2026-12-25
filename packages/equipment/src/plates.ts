import { amps, kva, kw, volts, type Model, type OneLineRating } from '@openline3d/core';

/** What a printed plate can say about one device or one lineup of the open drawing. */
interface Facts {
  rating: OneLineRating;
  name: string;
  high: number;
  low: number;
  phases?: number;
  load: boolean;
  /** the device, or everything in the lineup */
  ids: string[];
}

function factsOf(model: Model, id: string): Facts | null {
  const n = model.nodes.get(id);
  if (n) return { rating: n.rating, name: n.node.name ?? '', high: n.vLine, low: n.vLoad, phases: n.phases, load: n.node.type === 'load', ids: [id] };
  const a = model.assemblies.get(id);
  if (!a) return null;
  const ids = [...a.buses, ...a.devices];
  const first = model.nodes.get(ids[0] ?? '');
  const rating = { ...first?.rating, ...a.rating };
  const v = rating.v ?? first?.vLine ?? 0;
  return { rating, name: a.name ?? '', high: v, low: v, phases: first?.phases, load: false, ids };
}

/** Tags on the other end of the wires in one direction. Wires inside a lineup do not leave it. */
function neighbours(model: Model, f: Facts, up: boolean, port?: string): string {
  const tags = new Set<string>();
  for (const id of f.ids)
    for (const e of (up ? model.incoming : model.outgoing).get(id) ?? []) {
      const other = up ? e.from : e.to;
      if (port && e.port !== port) continue;
      if (f.ids.length > 1 && f.ids.includes(other)) continue;
      const n = model.nodes.get(other);
      if (n) tags.add(n.tag);
    }
  return [...tags].join(', ');
}

/** Words that a maker prints on any unit of the kind. */
const FIXED =
  /^(fed from|load (connections?|dump|terminals inside)|(battery )?breaker|switch|switchgear|switchboard|panelboard|metal-clad|motor control center|bypass cabinet|(automatic|static) transfer switch|power distribution unit|elevator personnel only)$/i;

/** One value of a plate from the drawing. Empty: the drawing does not say it. Null: the plate does not tell which value it means. */
function value(part: string, f: Facts, model: Model): string | null {
  const r = f.rating;
  const has = (v: number | undefined, text: (v: number) => string) => (v ? text(v) : '');
  if (FIXED.test(part)) return part;
  if (/^\d+ cabinets$/.test(part)) return '';
  if (/^[\d.,]+ k?V (to|-) [\d.,]+ k?V$/.test(part)) return f.high && f.low ? `${volts(f.high)}${part.includes(' to ') ? ' to ' : ' - '}${volts(f.low)}` : '';
  if (/^[\d.,]+ k?V inside$/.test(part)) return has(f.high, (v) => `${volts(v)} inside`);
  if (/^[\d.,]+ VOLTS$/.test(part)) return has(f.low, (v) => `${v} VOLTS`);
  if (/^[\d.,]+ k?V$/.test(part)) return f.high === f.low ? has(f.high, volts) : null;
  if (/^[\d.,]+ A$/.test(part)) return has(r.a, (v) => (/^\d{4}/.test(part) ? `${v} A` : amps(v)));
  if (/^[\d.,]+ kA$/.test(part)) return has(r.ka, (v) => `${v} kA`);
  if (/^[\d.,]+ [kM]VA$/.test(part)) return has(r.kva, (v) => (/^\d{4}/.test(part) ? `${v} kVA` : kva(v)));
  if (/^[\d.,]+ [kM]W$/.test(part)) return has(r.kw, kw);
  if (/^[\d.]+% Z$/.test(part)) return has(r.zPct, (v) => `${v}% Z`);
  if (/^\d+ Hz$/.test(part)) return `${model.doc.hz ?? 60} Hz`;
  if (/^\d ?PH$/.test(part)) return has(f.phases, (v) => part.replace(/\d/, String(v)));
  if (/^\d W$/.test(part)) return has(r.wires, (v) => `${v} W`);
  const poles = /^\d( pole| POLE| ?P)$/.exec(part);
  if (poles) return has(r.poles, (v) => `${v}${poles[1]}`);
  if (/^\d+$/.test(part)) return has(r.kva ?? r.a, String);
  const feed = /^Feed ([AB]): /.exec(part);
  if (feed) {
    const tags = neighbours(model, f, true, `feed${feed[1]}`);
    return tags && feed[0] + tags;
  }
  const wire = /^(FED FROM|FROM|FEEDS|SUPPLIES|TO|STARTER FOR) /i.exec(part);
  if (wire) {
    const tags = neighbours(model, f, /from/i.test(wire[1]!));
    return tags && wire[0] + tags;
  }
  // Words that are no tag are the name of the device. Sentence case is also used for the circuits of
  // a panel, which are other devices, so there only a load may use its name.
  if (part === 'SPARE' || (/ /.test(part) && part === part.toUpperCase())) return f.name.toUpperCase();
  if (/ /.test(part) && f.load) return f.name;
  return null;
}

/**
 * The words of a plate, made again from the open drawing. The model files carry the text of the
 * examples, and a rating of another plant must not stand on this one. Null when it cannot be told.
 */
export function plateText(text: string, model: Model, id: string): string | null {
  const f = factsOf(model, id);
  if (!f) return null;
  // tags of a wire may hold commas, so only the values are split at one
  const pieces = text.split(/( {2,}| \/ |, (?=\d+ (?:pole|Hz)))/);
  let out = '';
  for (let i = 0; i < pieces.length; i += 2) {
    const v = value(pieces[i]!, f, model);
    if (v === null) return null;
    if (v) out += (out && pieces[i - 1]!) + v;
  }
  return out;
}

/**
 * Which device a plate belongs to. The words of one plate share its place on the sheet, and the tag
 * among them names the device. A plate without a tag, such as the rating on the face of a breaker,
 * has the slot of its device as its last value. Slot -1 is the whole unit.
 */
export function plateOwner(words: readonly (readonly unknown[])[], slots: readonly (string | null)[], unit: string) {
  const at = (w: readonly unknown[]) => `${w[10]} ${w[11]}`;
  const owner = new Map<string, number>();
  for (const w of words) if (w[0] !== -2) owner.set(at(w), w[0] as number);
  const filled = slots.filter(Boolean);
  return (word: readonly unknown[]): string | null | undefined => {
    const slot = owner.get(at(word)) ?? (word[15] as number | undefined);
    if (slot === undefined) return filled.length === 1 ? filled[0] : undefined;
    return slot === -1 ? unit : slots[slot];
  };
}
