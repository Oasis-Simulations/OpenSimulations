/**
 * What is wrong with a document or a message, for the person who wrote it: which item, which field,
 * what stands there and what belongs there. The parser's own words ("expected string, received
 * undefined" at `nodes.1`) help nobody who does not know the parser.
 */
import type { z } from 'zod';

type ZodIssue = z.core.$ZodIssue;
type Path = readonly PropertyKey[];

export interface Subject {
  /** the item as a sentence starts with it: `Connection C1` */
  name: string;
  /** its id, when it has one */
  ids: string[];
  /** what is left of the path: the field in the item */
  field: Path;
  /** the fields that such an item has, to find a misspelt one. `rating.v` for a field inside a field. */
  fields?: readonly string[];
}

export interface Mistake {
  ids: string[];
  text: string;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
export const at = (input: unknown, path: Path): unknown => path.reduce<unknown>((x, k) => (isObject(x) ? x[k as string] : undefined), input);

/** Names that people use for a field that is called something else here. */
const ALIASES: Readonly<Record<string, string>> = {
  volts: 'v',
  voltage: 'v',
  kv: 'v',
  primary: 'v',
  secondary: 'vSecondary',
  amps: 'a',
  ampere: 'a',
  amperes: 'a',
  current: 'a',
  power: 'kw',
  watts: 'kw',
  kilowatts: 'kw',
  aic: 'ka',
  kaic: 'ka',
  impedance: 'zPct',
  z: 'zPct',
  frequency: 'hz',
  label: 'tag',
  description: 'name',
  title: 'name',
  kind: 'type',
  assembly: 'in',
  lineup: 'in',
  source: 'from',
  target: 'to',
  state: 'normal',
  position: 'normal',
  items: 'nodes',
  equipment: 'nodes',
  components: 'nodes',
  connections: 'edges',
  links: 'edges',
  cables: 'edges',
  lineups: 'assemblies',
  cabinets: 'assemblies',
};
/** Names that people give an item to say what feeds it. That is a connection, and no field of the item. */
const WIRING = new Set([
  'from',
  'to',
  'fedfrom',
  'fedby',
  'feeds',
  'feed',
  'source',
  'supply',
  'suppliedby',
  'upstream',
  'downstream',
  'parent',
  'child',
  'children',
  'connectedto',
  'connections',
]);

/**
 * Other words for a kind of item. Empty: the word means something that is no kind of item here, and
 * what looks like it would mislead: switchgear is not a switch.
 */
const KINDS: Readonly<Record<string, string>> = {
  xfmr: 'transformer',
  trafo: 'transformer',
  cb: 'breaker',
  gen: 'generator',
  genset: 'generator',
  service: 'utility',
  grid: 'utility',
  transferswitch: 'ats',
  automatictransferswitch: 'ats',
  statictransferswitch: 'sts',
  staticswitch: 'sts',
  switchgear: '',
  switchboard: '',
  motor: 'load',
  pump: 'load',
  chiller: 'load',
};
/**
 * Other words for a state, a position or a source. Only words that mean the same: nothing here is
 * found by its spelling, because "de-energized" is spelt almost like "energized" and "s3" like "s1".
 */
const SAME: Readonly<Record<string, string>> = {
  deenergized: 'dead',
  deenergised: 'dead',
  energised: 'energized',
  live: 'energized',
  normallyopen: 'open',
  normallyclosed: 'closed',
  close: 'closed',
  shut: 'closed',
  trip: 'tripped',
};
/** On a handle these two are positions. As a state they may mean the position or the voltage. */
const HANDLE: Readonly<Record<string, string>> = { on: 'closed', off: 'open' };
const NOT_A_STATE: Readonly<Record<string, string>> = {
  on: '"on" can mean a closed breaker or voltage, and a closed breaker can stand on a dead bus.',
  off: '"off" can mean an open breaker or no voltage, and a breaker can be open with voltage on one side.',
};
/** A list with one of these holds states, positions or sources. */
const OPPOSITES = new Set(['energized', 'dead', 'open', 'closed', 'normal', 'emergency', 's1', 's2']);

/** The state that another system means, or its own word when that is none of ours. `off` is not here: see `HANDLE`. */
export function stateWord(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const w = plain(value);
  return w === 'dead' || w === 'energized' || w === 'unknown' ? w : SAME[w] === 'dead' || SAME[w] === 'energized' ? SAME[w] : value;
}

const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');

/** How many letters to change, add or take away to get from one word to the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let k = 1; k <= b.length; k++) next.push(Math.min(row[k]! + 1, next[k - 1]! + 1, row[k - 1]! + (a[i - 1] === b[k - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** The word that was probably meant, or null when that is not clear. `words` may hold `rating.v`: its last part counts. */
function meant(word: string, words: readonly string[]): string | null {
  const w = plain(word).slice(0, 40);
  if (!w) return null;
  const last = (x: string) => plain(x.slice(x.lastIndexOf('.') + 1));
  const alias = Object.hasOwn(ALIASES, w) ? plain(ALIASES[w]!) : null;
  const [near, next] = words.map((x) => ({ x, d: distance(w, last(x)) })).sort((a, b) => a.d - b.d);
  return (
    words.find((x) => last(x) === w) ??
    (alias && words.find((x) => last(x) === alias)) ??
    (near && near.d !== next?.d && w.length > 3 && near.d <= (w.length > 6 ? 2 : 1) ? near.x : null) ??
    (w.length > 4 ? (words.find((x) => last(x).length > 2 && (w.endsWith(last(x)) || w.startsWith(last(x)))) ?? null) : null)
  );
}

/** What to say after "It must be" about a value from a list: the word that was meant, or why the page cannot tell. */
function hint(value: string, words: readonly string[]): string {
  const w = plain(value);
  const say = (x: string | null | undefined) => (x && words.includes(x) ? ` Did you mean "${x}"?` : '');
  const own = words.find((x) => plain(x) === w);
  if (own) return say(own);
  if (words.some((x) => OPPOSITES.has(x))) {
    if (!Object.hasOwn(HANDLE, w)) return say(Object.hasOwn(SAME, w) ? SAME[w] : null);
    return words.includes('dead') ? ` ${NOT_A_STATE[w]}` : say(HANDLE[w]);
  }
  if (KINDS[w] === '' && Object.hasOwn(KINDS, w)) return ' A lineup stands in "assemblies", and its breakers and buses name it in "in".';
  return say(Object.hasOwn(KINDS, w) ? KINDS[w] : meant(value, words));
}

const short = (x: string) => (x.length > 40 ? `${x.slice(0, 40)}...` : x);
function shown(x: unknown): string {
  if (typeof x === 'string') return x === '' ? 'empty' : `the text "${short(x)}"`;
  if (typeof x === 'number') return Number.isFinite(x) ? String(x) : 'not a number';
  if (Array.isArray(x)) return x.length === 1 ? 'a list with 1 entry' : `a list with ${x.length} entries`;
  return isObject(x) ? 'an object' : String(x);
}

const TYPES: Readonly<Record<string, string>> = {
  number: 'a number, without quotes and without a unit',
  int: 'a whole number',
  string: 'a text in quotes',
  boolean: 'true or false',
  array: 'a list',
  tuple: 'a list',
  object: 'an object with fields',
  record: 'an object with fields',
};
const orList = (x: readonly string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} or ${x.at(-1)}` : x.join());
const quoted = (v: unknown) => (typeof v === 'string' ? `"${v}"` : String(v));

/** What belongs there, to stand after "It must be". */
function wanted(i: ZodIssue): string {
  switch (i.code) {
    case 'invalid_type':
      return TYPES[i.expected] ?? 'something else';
    case 'invalid_value':
      return orList(i.values.map(quoted));
    case 'invalid_union': {
      const inner = i.errors.flat();
      const values = inner.flatMap((x) => (x.code === 'invalid_value' ? x.values : []));
      return values.length ? orList(values.map(quoted)) : orList([...new Set(inner.map(wanted))]);
    }
    case 'too_small':
      if (i.origin === 'string') return 'a text with one character or more';
      if (i.origin === 'array' || i.origin === 'tuple') return `a list with at least ${i.minimum} ${i.minimum === 1 ? 'entry' : 'entries'}`;
      return i.inclusive === false ? `more than ${i.minimum}` : `${i.minimum} or more`;
    case 'too_big':
      if (i.origin === 'string') return `at most ${i.maximum} characters long`;
      if (i.origin === 'array' || i.origin === 'tuple') return `a list with at most ${i.maximum} entries`;
      return `${i.maximum} at the most`;
    case 'invalid_format':
      return i.format === 'datetime' ? 'a time such as 2026-01-15T09:30:00Z' : 'written in another way';
    default:
      return 'something else';
  }
}

/** Each thing that the parser found, as a sentence. `subject` says what a path is about. */
export function mistakesOf(issues: readonly ZodIssue[], input: unknown, subject: (path: Path) => Subject): Mistake[] {
  const out: Mistake[] = [];
  for (const i of issues) {
    const s = subject(i.path);
    const field = s.field.map((k) => (typeof k === 'number' ? `entry ${k + 1}` : String(k))).join('.');
    const say = (text: string) => out.push({ ids: s.ids, text: `${s.name}: ${text}` });
    const value = at(input, i.path);
    if (i.code === 'unrecognized_keys') {
      const inside = field ? `${field}.` : '';
      for (const k of i.keys) {
        const fields = s.fields ?? [];
        // first beside it, then anywhere in the item: `kva` belongs into `rating`
        const beside = fields.filter((f) => f.startsWith(inside) && !f.slice(inside.length).includes('.'));
        const m = meant(k, beside) ?? meant(k, fields);
        const wiring = !m && fields.includes('in') && WIRING.has(plain(k));
        const more = m ? ` Did you mean "${m}"?` : wiring ? ' What feeds what stands in "edges", for example { "from": "UTIL", "to": "MAIN" }.' : '';
        say(`"${inside}${short(k)}" is not a field of this format.${more}`);
      }
    } else if (i.code === 'invalid_key') say(`"${short(String(i.path.at(-1)))}" is not an id. An id has 1 to 64 characters.`);
    else if (i.code === 'custom') say(`${field ? `"${field}" ` : ''}${i.message}.`);
    else if (!field) say(`this is ${value === undefined ? 'missing' : shown(value)}. It must be ${wanted(i)}.`);
    else if (value === undefined) say(`"${field}" is missing. It must be ${wanted(i)}.`);
    else {
      const long = i.code === 'too_big' && typeof value === 'string' ? `${value.length} characters long` : shown(value);
      const more =
        i.code === 'invalid_value' && typeof value === 'string' && i.values.length > 1
          ? hint(
              value,
              i.values.filter((v): v is string => typeof v === 'string'),
            )
          : '';
      say(`"${field}" is ${long}. It must be ${wanted(i)}.${more}`);
    }
  }
  return out;
}
