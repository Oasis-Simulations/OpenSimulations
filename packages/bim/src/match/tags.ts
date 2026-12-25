/** Equipment tags the way people write them: `XFMR-01`, `TX 1`, `Transformer: T1`. */

/** What a unit is, coarsely. Only used to tell a likely element from an unlikely one. */
export type Kind = 'board' | 'transformer' | 'generator' | 'storage' | 'cooling' | 'pump' | 'rack' | 'utility' | 'load';

/** Words and short forms for a class of equipment, each with its usual form. */
const CLASS: Record<string, string> = {
  XFMR: 'XFMR', XFRMR: 'XFMR', XFR: 'XFMR', XF: 'XFMR', TX: 'XFMR', TR: 'XFMR', TRF: 'XFMR', TFMR: 'XFMR', TRANSF: 'XFMR', TRANSFORMER: 'XFMR', TRAFO: 'XFMR',
  GEN: 'GEN', GENSET: 'GEN', GENERATOR: 'GEN', EG: 'GEN', DG: 'GEN',
  UPS: 'UPS', BAT: 'BAT', BATT: 'BAT', BATTERY: 'BAT',
  ATS: 'ATS', STS: 'STS', PDU: 'PDU', RPP: 'RPP',
  PNL: 'PNL', PANEL: 'PNL', PANELBOARD: 'PNL', PNLBD: 'PNL', PBD: 'PNL',
  SWBD: 'SWBD', SWB: 'SWBD', SWITCHBOARD: 'SWBD',
  SWGR: 'SWGR', SWG: 'SWGR', SWITCHGEAR: 'SWGR',
  MCC: 'MCC', MBP: 'MBP', DISC: 'DISC', DISCONNECT: 'DISC',
  CRAH: 'CRAH', CRAC: 'CRAC', CH: 'CH', CHLR: 'CH', CHILLER: 'CH',
  PMP: 'PUMP', PUMP: 'PUMP', UTIL: 'UTIL', UTILITY: 'UTIL', ROW: 'ROW',
}; // prettier-ignore
/** One letter that stands for a class, but only on equipment of that class. */
const SHORT: Partial<Record<string, string>> = { XFMR: 'T', GEN: 'G', PUMP: 'P', ROW: 'R', BAT: 'B' };
const SPOKEN: [RegExp, string][] = [
  [/\bAUTO(MATIC)?\s+TRANSFER\s+SWITCH(ES)?\b/g, 'ATS'],
  [/\bSTATIC\s+TRANSFER\s+SWITCH(ES)?\b/g, 'STS'],
  [/\bMOTOR\s+CONTROL\s+CENT(ER|RE)\b/g, 'MCC'],
  [/\bMAIN\s+SWITCHBOARD\b/g, 'MSB'],
  [/\bMAINTENANCE\s+BYPASS(\s+(PANEL|CABINET))?\b/g, 'MBP'],
  [/\bPOWER\s+DISTRIBUTION\s+UNIT\b/g, 'PDU'],
  [/\bREMOTE\s+POWER\s+PANEL\b/g, 'RPP'],
  [/\bUNINTERRUPTIBLE\s+POWER\s+SUPPLY\b/g, 'UPS'],
  [/\bRACK\s+ROW\b/g, 'ROW'],
];
const KIND_OF: Record<string, Kind> = {
  XFMR: 'transformer', GEN: 'generator', UPS: 'storage', BAT: 'storage', ATS: 'board', STS: 'board', PDU: 'board', RPP: 'board', PNL: 'board', SWBD: 'board', SWGR: 'board',
  MCC: 'board', MBP: 'board', DISC: 'board', CRAH: 'cooling', CRAC: 'cooling', CH: 'cooling', PUMP: 'pump', UTIL: 'utility', ROW: 'rack',
}; // prettier-ignore

/** After one of these words a text names another element: "LP-1 fed from MSB-A". */
const RELATION = new Set([
  'FROM',
  'FED',
  'FEEDS',
  'FEEDING',
  'TO',
  'SERVES',
  'SERVING',
  'SERVED',
  'FOR',
  'BY',
  'VIA',
  'OF',
  'AT',
  'NEAR',
  'IN',
  'ON',
  'BEHIND',
  'ABOVE',
  'BELOW',
  'SUPPLY',
  'SUPPLIES',
]);
/** Before one of these words a tag names what the thing belongs to: "MSB-A housekeeping pad". */
const BELONGS = new Set([
  'ROOM',
  'RM',
  'PAD',
  'HOUSEKEEPING',
  'LABEL',
  'NAMEPLATE',
  'CABLE',
  'FEEDER',
  'CONDUIT',
  'BREAKER',
  'DOOR',
  'CLEARANCE',
  'SIGN',
  'SUPPORT',
  'SUPPORTS',
  'BASE',
  'PLINTH',
  'TRAY',
  'BUSWAY',
]);

export function tidy(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‐-―−]/g, '-')
    .toUpperCase()
    .trim();
}
export function wordsOf(text: string): string[] {
  let s = tidy(text);
  for (const [re, to] of SPOKEN) s = s.replace(re, to);
  return s.split(/[\s,;:/\\()[\]{}|"'=+<>]+/).filter((w) => /[A-Z0-9]/.test(w));
}
/** Letters and numbers apart, numbers without leading zeros, classes in their usual form. */
export function tokensOf(word: string): string[] {
  return (word.match(/[A-Z]+|\d+/g) ?? []).map((t) => (/^\d/.test(t) ? t.replace(/^0+(?=\d)/, '') : (CLASS[t] ?? t)));
}
/** Tokens as one key. Two numbers next to each other stay apart, so `1-1` is not `11`. */
export function keyOf(tokens: readonly string[]): string {
  return tokens.reduce((s, t) => (/\d$/.test(s) && /^\d/.test(t) ? `${s}.${t}` : s + t), '');
}
export const isClass = (t: string) => t in KIND_OF;
export const kindOfClass = (t: string): Kind | undefined => KIND_OF[t];

/** Enough of a tag is left to tell one unit from the next. */
const strong = (t: readonly string[]) => t.length >= 2 || (t[0]?.length ?? 0) >= 3;

/** `L2-LP-1`, `LVL02_LP-1`, `2F-LP-1`, `B1.LP-1`: a storey in front of a tag, and the tag. */
const STOREY = /^(?:(L|LV|LVL|LEVEL|FL|FLR|FLOOR|F|B)0*(\d{1,2})|0*(\d{1,2})(F|FL))[-_.](.+)$/;
function storeyOf(word: string): { storey: string; rest: string[] } | null {
  const m = STOREY.exec(word);
  if (!m) return null;
  const rest = tokensOf(m[5]!);
  // `L2-1` is a tag of its own, and so is `L2-A`
  return rest.length >= 2 || (rest[0]?.length ?? 0) >= 3 ? { storey: `${m[1] === 'B' ? 'B' : ''}${m[2] ?? m[3]}`, rest } : null;
}
/** `Level 02`, `02 - Office`, `L2` are storey 2; `B1` and `Basement 1` are storey B1. */
export function isStorey(name: string, storey: string): boolean {
  const t = tidy(name);
  const m = /\d+/.exec(t);
  return !!m && `${/^(B\d|BASEMENT|CELLAR|-)/.test(t) ? 'B' : ''}${Number(m[0])}` === storey;
}
/** Low enough that two storeys with the same tag stay a question, high enough for one to match. */
const STOREY_WEIGHT = 0.72;

export interface Variant {
  key: string;
  weight: number;
  /** the tag without this storey: only good for an element on it */
  storey?: string;
}
/** Every way a tag may be written, best first. */
export function variantsOf(tag: string, kind: Kind | null): Variant[] {
  const t = wordsOf(tag).flatMap(tokensOf);
  // a leading T, G or P is the class only when the unit is of that class
  for (const [cls, letter] of Object.entries(SHORT)) if (t.length > 1 && t[0] === letter && KIND_OF[cls] === kind) t[0] = cls;
  const out: Variant[] = [{ key: keyOf(t), weight: 0.95 }];
  const swap = (to: string | undefined, weight: number) => {
    if (to && t.length > 1) out.push({ key: keyOf([to, ...t.slice(1)]), weight });
  };
  if (t[0]) swap(SHORT[t[0]], 0.88);
  if (t[0] === 'SWBD') swap('SWGR', 0.8);
  if (t[0] === 'SWGR') swap('SWBD', 0.8);
  if (t[0] === 'CRAH') swap('CRAC', 0.8);
  if (t.length > 1 && isClass(t[0]!) && strong(t.slice(1))) out.push({ key: keyOf(t.slice(1)), weight: 0.86 });
  const s = storeyOf(tidy(tag));
  if (s) out.push({ key: keyOf(s.rest), weight: STOREY_WEIGHT, storey: s.storey });
  return out.filter((v) => v.key.length > 0);
}

export interface Window {
  key: string;
  raw: string;
  tokens: string[];
  /** 1 for the whole text, less for a part of it or after a class word was dropped */
  weight: number;
  /** class word that was dropped */
  dropped?: string;
  /** a storey was dropped */
  storey?: string;
}
/** Every run of words in a text that could be a tag. */
export function windowsOf(text: string): Window[] {
  const words = wordsOf(text).slice(0, 40);
  const tokens = words.map(tokensOf);
  const whole = words.length;
  const out: Window[] = [];
  for (let i = 0; i < whole; i++) {
    let related = 1;
    for (let j = Math.max(0, i - 3); j < i; j++) if (RELATION.has(words[j]!)) related = 0.3;
    const run: string[] = [];
    for (let n = 1; n <= 4 && i + n <= whole; n++) {
      if (RELATION.has(words[i + n - 1]!)) break;
      run.push(...tokens[i + n - 1]!);
      const all = n === whole;
      const next = words[i + n];
      const weight = (all ? 1 : 0.93) * related * (next && BELONGS.has(next) ? 0.6 : 1);
      out.push({ key: keyOf(run), raw: words.slice(i, i + n).join(' '), tokens: [...run], weight });
      if (n === 1 && run.length > 1 && isClass(run[0]!) && strong(run.slice(1)))
        out.push({ key: keyOf(run.slice(1)), raw: words[i]!, tokens: run.slice(1), weight: weight * 0.93, dropped: run[0]! });
      const s = n === 1 ? storeyOf(words[i]!) : null;
      if (s) out.push({ key: keyOf(s.rest), raw: words[i]!, tokens: s.rest, weight: weight * STOREY_WEIGHT, storey: s.storey });
    }
  }
  return out;
}

/** How alike two tags are when they are not the same: 0 when a number or a single letter differs. */
export function likeness(tag: readonly string[], other: readonly string[]): number {
  const marks = (t: readonly string[]) => t.filter((x) => /^\d/.test(x) || x.length === 1);
  const [a, b] = [marks(tag), marks(other)];
  const nums = (t: string[]) => t.filter((x) => /^\d/.test(x)).join('.');
  if (a.length === b.length && [...a].sort().join() === [...b].sort().join() && nums(a) === nums(b) && [...tag].sort().join() === [...other].sort().join()) return 0.95;
  const rest = [...other];
  let same = 0;
  for (const t of tag) {
    let i = rest.indexOf(t);
    let v = 1;
    if (i < 0 && t.length >= 3 && !/^\d/.test(t)) {
      i = rest.findIndex((r) => r.length >= 3 && !/^\d/.test(r) && near(t, r));
      v = 0.6;
    }
    if (i < 0) continue;
    rest.splice(i, 1);
    same += v;
  }
  const lost = a.filter((x) => !b.includes(x)).length;
  const added = b.filter((x) => !a.includes(x)).length;
  if (lost && added) return 0;
  return (2 * same) / (tag.length + other.length);
}
/** One letter wrong, missing, extra, or two letters the wrong way round. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || y.slice(1) === x || x.slice(1) === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
