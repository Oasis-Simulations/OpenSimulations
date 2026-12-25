/**
 * Interlocks: what the notes and labels say about devices that must not be closed together. A
 * lost interlock lets a person parallel two sources, so one that is mentioned and not understood
 * is always reported.
 */
import type { Issue, OneLine, OneLineEdge, OneLineNode } from '@openline3d/core';
import { boxOf, dist, gap, grow, join, mid, type Box, type Seg } from '../drawing';
import { plain } from '../limits';
import { Flow } from '../positions';
import type { Note } from './notes';
import { toBlocks, type Line } from './words';

type Interlock = OneLine['interlocks'][number];

const SAYS =
  /\b(ELECTRICALLY |MECHANICALLY |KEY )?(INTER-?\s?LOCK(S|ED|ING)?|KIRK\s*KEYS?|KEY\s*LOCKS?|TRAPPED\s+KEYS?|ENCLAVAMIENTO|INTERTRAVAMENTO|INTERVERROUILLAGE|VERRIEGELUNG)\b/i;
const says = (s: string) => SAYS.test(s.replace(/_/g, ' '));
/** Interlocks of doors, fans and alarms do not hold two breakers apart. */
const OTHER = /\b(DOOR|FAN|DAMPER|FIRE ALARM|SMOKE|E-?STOP|EMERGENCY STOP|VENTILATION|COVER|GAS|PRESSURE|FLOW|LEVEL)\b/i;
const KEY = /^\(?(K(?:EY|I)?[- ]?(\d{1,2}[A-Z]?|[A-Z]))\)?$/i;
/** One key at several places: it names a lock, and not the device beside it. */
export const keysOf = (lines: readonly Line[]): Set<Line> => {
  const all = lines.filter((l) => KEY.test(l.s.trim()));
  return new Set(all.filter((l) => all.some((q) => q !== l && q.s.trim().toUpperCase() === l.s.trim().toUpperCase())));
};
const NUMBER: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5, SIX: 6 };
const num = (s: string) => NUMBER[s.toUpperCase()] ?? Number(s);
const N = '(ONE|TWO|THREE|FOUR|FIVE|SIX|[1-6])';

/** How many the text lets close. Null when it does not say. */
export function allowed(text: string, of: number): number | null {
  const s = text.replace(/[()]/g, ' ').replace(/\s+/g, ' ');
  const share = new RegExp(`\\b${N}\\s+(?:OUT\\s+)?OF\\s+(?:THE\\s+)?${N}\\b`, 'i').exec(s);
  if (share && num(share[2]!) === of) return num(share[1]!);
  const only = new RegExp(`\\b(?:ONLY|MAX(?:IMUM)?\\.?(?:\\s+OF)?|NO MORE THAN|NOT MORE THAN)\\s+(?:ANY\\s+)?${N}\\b`, 'i').exec(s);
  if (only) return num(only[1]!);
  if (/\b(NOT BOTH|EITHER|ONLY ONE)\b/i.test(s) || /\b(SIMULTANEOUS|SAME TIME|PARALLEL)/i.test(s)) return of === 2 ? 1 : null;
  return null;
}

export interface Seen {
  node: OneLineNode;
  box: Box;
  /** the tag was read from the drawing */
  tagged: boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function readInterlocks(o: { devices: readonly Seen[]; edges: readonly OneLineEdge[]; lines: readonly Line[]; dashes: readonly Seg[]; notes: readonly Note[]; u: number }): {
  interlocks: Interlock[];
  issues: Issue[];
} {
  const { u } = o;
  const net = new Flow(
    o.devices.map((d) => d.node),
    o.edges,
  );
  const contacts = o.devices.filter((d) => d.node.type === 'breaker' || d.node.type === 'switch');
  const interlocks: Interlock[] = [];
  const issues: Issue[] = [];
  const named = new Set<string>();
  const label = (d: Seen) => d.node.tag ?? d.node.id;
  const list = (ds: readonly Seen[]) => (ds.length < 3 ? ds.map(label).join(' and ') : `${ds.slice(0, -1).map(label).join(', ')} and ${label(ds.at(-1)!)}`);
  const key = (ds: readonly Seen[]) =>
    ds
      .map((d) => d.node.id)
      .sort()
      .join('|');

  /** Writes the rule when it fits the circuit, and tells the reader of the result in any case. */
  const settle = (all: Seen[], words: string, told: number | null, certain: boolean) => {
    const ds = [...all].sort((a, b) => Math.round((mid(a.box)[1] - mid(b.box)[1]) / (4 * u)) || mid(a.box)[0] - mid(b.box)[0]);
    const k = key(ds);
    if (named.has(k)) return;
    named.add(k);
    const ids = ds.map((d) => d.node.id);
    const quote = words ? ` The drawing says: "${plain(words, 160).replace(/\.$/, '')}".` : '';
    const free = net.rivals(ids);
    const max = told !== null && told >= 1 && told < ds.length ? told : free;
    // a rule that is stricter than the circuit needs would keep a bus dead: that is for a person to decide
    if (certain && max !== null && !(free !== null && max < free) && net.fits(ids, max)) {
      interlocks.push({ id: `K${interlocks.length + 1}`, kind: 'max-closed', max, ids, name: `Interlock ${list(ds)}`.slice(0, 120) });
      issues.push({ severity: 'warning', code: 'interlock', ids, text: `${list(ds)} are interlocked: only ${max} of ${ds.length} can be closed.${quote} Check this rule.` });
    } else
      issues.push({
        severity: 'warning',
        code: 'interlock-unclear',
        ids,
        text: `The drawing shows an interlock near ${list(ds)}.${quote} The rule was not clear, so nothing holds these devices apart here. Add the interlock.`,
      });
  };

  // ---- one key letter beside two or more devices
  const keys = new Map<string, Seen[]>();
  for (const l of o.lines) {
    const m = KEY.exec(l.s.trim());
    if (!m) continue;
    const d = contacts.map((d) => ({ d, g: gap(d.box, l.box) })).sort((a, b) => a.g - b.g)[0];
    if (!d || d.g > 4 * u) continue;
    const k = m[1]!.toUpperCase().replace(/[- ]/g, '');
    const q = keys.get(k);
    if (!q) keys.set(k, [d.d]);
    else if (!q.includes(d.d)) q.push(d.d);
  }
  for (const [k, ds] of keys) if (ds.length >= 2 && net.rivals(ds.map((d) => d.node.id)) !== null) settle(ds, `key ${k}`, null, true);

  // ---- words, from the notes and from everywhere on the page
  const blocks = toBlocks(o.lines.filter((l) => l.s.length > 2));
  const said: { text: string; at: Box | null }[] = o.notes.filter((n) => says(n.text)).map(({ text }) => ({ text, at: null }));
  const noted = new Set(o.notes.flatMap((n) => n.lines));
  for (const b of blocks) {
    const hit = b.lines.find((l) => says(l.s));
    if (!hit || noted.has(hit)) continue;
    const text = b.lines.map((l) => l.s).join(' ');
    said.push({ text: text.length < 400 ? text : hit.s, at: hit.box });
  }
  const taken = new Set<Seg>();
  const asked = new Set<string>();
  /** a label between two of three devices whose rule is known, and that gives no count of its own */
  const covered = (ds: readonly Seen[], text: string) => allowed(text, ds.length) === null && interlocks.some((k) => ds.every((d) => k.ids.includes(d.node.id)));
  for (const s of said) {
    // a tag without a number has to stand there in the same capitals
    const known = contacts.filter((d) => {
      const t = label(d);
      return d.tagged && t.length > 1 && new RegExp(`(^|[^A-Z0-9-])${escape(t)}(?![A-Z0-9]|-[A-Z0-9])`, /\d/.test(t) ? 'i' : '').test(s.text);
    });
    // two devices with one tag: the words do not say which
    const once = known.filter((d) => known.filter((x) => label(x) === label(d)).length === 1);
    if (once.length >= 2) {
      settle(once, s.text, allowed(s.text, once.length), once.length === known.length);
      continue;
    }
    if (OTHER.test(s.text) && !known.length) continue;
    if (s.at) {
      const line = o.dashes.filter((q) => !taken.has(q) && gap(boxOf([q.a, q.b]), s.at!) < 2.5 * u).flatMap((q) => ends(q, contacts, u).map((pair) => ({ q, pair })))[0];
      if (line) {
        taken.add(line.q);
        if (!covered(line.pair, s.text)) settle(line.pair, s.text, allowed(s.text, 2), true);
        continue;
      }
      // the words stand between the devices, and these are the only ones that could feed one place from two sides
      const near = contacts.filter((d) => gap(d.box, s.at!) < 14 * u);
      const sets = net.groups(near.map((d) => d.node.id)).map((ids) => ids.map((i) => near.find((d) => d.node.id === i)!));
      const inside = sets.filter((ds) => gap(grow(ds.map((d) => d.box).reduce(join), u), s.at!) === 0);
      if (inside.length === 1) {
        if (!covered(inside[0]!, s.text)) settle(inside[0]!, s.text, allowed(s.text, inside[0]!.length), true);
        continue;
      }
    }
    // a word in a legend, when the keys on the drawing have already said which devices are meant
    if (!known.length && interlocks.length && s.text.length < 30) continue;
    const all = net.groups(contacts.map((d) => d.node.id));
    if (!known.length && all.length === 1) {
      const set = all[0]!.map((i) => contacts.find((d) => d.node.id === i)!);
      settle(set, s.text, allowed(s.text, set.length), true);
      continue;
    }
    const near = s.at ? contacts.filter((d) => gap(d.box, s.at!) < 6 * u).sort((a, b) => gap(a.box, s.at!) - gap(b.box, s.at!)) : [];
    const seen = known.length ? known : near.slice(0, 3);
    // the same words again, at the same devices or at none
    const same = `${s.text}|${key(seen)}`;
    if (asked.has(same)) continue;
    asked.add(same);
    issues.push({
      severity: 'warning',
      code: 'interlock-unclear',
      ids: seen.map((d) => d.node.id),
      text: `The drawing speaks of an interlock: "${plain(s.text, 160)}". ${seen.length ? `It stands near ${list(seen)}. ` : ''}Which devices it holds apart was not clear, so it is not in the model. Add it.`,
    });
  }

  // ---- a dashed line from one device to another, without a word: it can also mean that they move together
  for (const q of o.dashes) {
    if (taken.has(q)) continue;
    const pair = ends(q, contacts, u)[0];
    if (!pair || net.rivals(pair.map((d) => d.node.id)) === null) continue;
    settle(pair, '', null, false);
  }
  return { interlocks, issues };
}

/** The two devices that a dashed line joins. */
function ends(q: Seg, devices: readonly Seen[], u: number): Seen[][] {
  if (dist(q.a, q.b) < 3 * u) return [];
  const at = (p: Seg['a']) =>
    devices
      .map((d) => ({ d, g: gap(d.box, [...p, ...p]) }))
      .filter((x) => x.g < 1.2 * u)
      .sort((a, b) => a.g - b.g || dist(mid(a.d.box), p) - dist(mid(b.d.box), p))[0]?.d;
  const [a, b] = [at(q.a), at(q.b)];
  return a && b && a !== b ? [[a, b]] : [];
}
