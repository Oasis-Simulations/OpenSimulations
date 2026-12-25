import { SWITCHING, type Model } from '@openline3d/core';
import type { BuildingElement, MatchResult, TagMatch } from '../types';
import { isWeak } from '../load/tag-texts';
import { assign } from './assign';
import { agreement, kindOfElement, kindOfUnit, sizeCheck } from './kinds';
import { isStorey, kindOfClass, likeness, tidy, tokensOf, variantsOf, windowsOf, wordsOf, type Kind, type Window } from './tags';

/** A pair below this is only offered for review. */
const MATCH = 0.6;
const SHOW = 0.3;
const MAX_CANDIDATES = 6;

interface Unit {
  id: string;
  /** texts to look for, with how much a hit counts */
  tags: { text: string; weight: number }[];
  kind: Kind;
}
interface Entry {
  element: number;
  text: string;
  source: string;
  window: Window;
}
interface Pair {
  element: number;
  score: number;
  why: string;
}

/**
 * Find the building element of each unit in the one-line. Devices built into a lineup, and breakers
 * mounted on a generator or battery, get the element of that unit. `fixed` holds matches that a
 * person has chosen: they are kept, and the rest is worked out around them.
 */
export function matchTags(model: Model, elements: readonly BuildingElement[], fixed: readonly TagMatch[] = []): MatchResult {
  const units: Unit[] = [];
  const hosts = new Map<string, string>();
  for (const a of model.assemblies.values()) units.push({ id: a.id, tags: tagsFor(a.tag, a.id, a.name), kind: kindOfUnit({ assembly: a }) });
  for (const [id, n] of model.nodes) {
    if (n.assembly) hosts.set(id, n.assembly);
    else if (SWITCHING.has(n.node.type)) {
      const near = [...model.incoming.get(id)!.map((e) => e.from), ...model.outgoing.get(id)!.map((e) => e.to)];
      const machine = near.find((x) => ['generator', 'battery'].includes(model.nodes.get(x)!.node.type));
      if (machine) hosts.set(id, machine);
    }
    if (!hosts.has(id)) units.push({ id, tags: tagsFor(n.tag, id, n.node.name), kind: kindOfUnit({ node: n }) });
  }

  const index = new Index(elements);
  const place = new Map(elements.map((e, i) => [e.id, i]));
  const matches: TagMatch[] = [];
  const used = new Set<number>();
  const known = new Set([...units.map((u) => u.id), ...hosts.keys()]);
  // a match that was saved for a unit which is gone since then holds nothing
  const settled = new Map(fixed.filter((f) => known.has(f.id) && place.has(f.element) && !f.via).map((f) => [f.id, f]));
  for (const f of settled.values()) if (!hosts.has(f.id)) used.add(place.get(f.element)!);

  const open = units.filter((u) => !settled.has(u.id));
  const pairs = new Map(open.map((u) => [u.id, index.find(u)]));
  const cols = [
    ...new Set(
      open.flatMap((u) =>
        pairs
          .get(u.id)!
          .filter((p) => p.score >= MATCH && !used.has(p.element))
          .map((p) => p.element),
      ),
    ),
  ].sort((a, b) => a - b);
  const colOf = new Map(cols.map((c, i) => [c, i]));
  const table = open.map((u) => {
    const row = new Float64Array(cols.length);
    // the order of equal pairs decides between them; a high power keeps one exact match worth more than two weak ones
    pairs.get(u.id)!.forEach((p, rank) => {
      const c = colOf.get(p.element);
      if (c !== undefined && p.score >= MATCH) row[c] = p.score ** 8 + 1e-3 / (rank + 1);
    });
    return row;
  });
  // a unit that no element fits takes no part: each one would cost as much as all the others together
  const rows = open.flatMap((_, r) => (table[r]!.some((x) => x > 0) ? [r] : []));
  const at = assign(rows.length, cols.length, (r, c) => table[rows[r]!]![c]!);
  const chosen = new Map(rows.map((r, i) => [r, at[i]!]));
  const candidates: Record<string, TagMatch[]> = {};
  const missing: string[] = [];
  const found = new Map<string, TagMatch>();
  const toMatch = (id: string, p: Pair): TagMatch => ({ id, element: elements[p.element]!.id, score: Math.round(p.score * 100) / 100, why: p.why });
  open.forEach((u, r) => {
    const c = chosen.get(r) ?? -1;
    const list = pairs.get(u.id)!;
    const hit = c >= 0 && table[r]![c]! > 0 ? list.find((p) => p.element === cols[c]) : undefined;
    if (hit) {
      used.add(hit.element);
      found.set(u.id, toMatch(u.id, hit));
    } else missing.push(u.id);
    const others = list.filter((p) => p !== hit).slice(0, MAX_CANDIDATES);
    if (others.length) candidates[u.id] = others.map((p) => toMatch(u.id, p));
  });
  for (const u of units) {
    const m = settled.get(u.id) ?? found.get(u.id);
    if (m) matches.push(m);
  }

  // ---------------------------------------------------------------- devices follow their lineup
  const byUnit = new Map(matches.map((m) => [m.id, m]));
  for (const [id, host] of hosts) {
    const own = settled.get(id);
    if (own) {
      matches.push(own);
      continue;
    }
    const n = model.nodes.get(id)!;
    const h = byUnit.get(host);
    const box = h ? elements[place.get(h.element)!]! : undefined;
    // a device can be modelled on its own, inside or on the face of the lineup
    const hit =
      n.node.type === 'bus'
        ? undefined
        : index
            .find({ id, tags: [{ text: n.tag, weight: 1 }], kind: kindOfUnit({ node: n }) })
            .find((p) => p.score >= 0.8 && !used.has(p.element) && (!box || inside(elements[p.element]!, box)));
    if (hit) {
      used.add(hit.element);
      matches.push(toMatch(id, hit));
    } else if (h) {
      const tag = model.assemblies.get(host)?.tag ?? model.nodes.get(host)!.tag;
      matches.push({ id, element: h.element, score: h.score, why: `Part of ${tag}.`, via: host, ...(h.confirmed ? { confirmed: true } : {}) });
    }
  }
  return { matches, candidates, missing };
}

function tagsFor(tag: string, id: string, name?: string): Unit['tags'] {
  const out = [{ text: tag, weight: 1 }];
  if (id !== tag && !id.endsWith(':gear')) out.push({ text: id, weight: 0.95 });
  // "Main switchgear A" can find its element, "Main switchgear" is not enough to tell two apart
  if (name && name !== tag && /(^|[^A-Za-z])([A-Za-z]|\d+)$/.test(name.trim())) out.push({ text: name, weight: 0.85 });
  return out;
}

function inside(e: BuildingElement, box: BuildingElement) {
  return [0, 1, 2].every((k) => Math.abs(e.center[k]! - box.center[k]!) <= box.size[k]! / 2 + 0.3);
}

class Index {
  private byKey = new Map<string, Entry[]>();
  private byToken = new Map<string, Entry[]>();
  constructor(private elements: readonly BuildingElement[]) {
    elements.forEach((e, element) => {
      if (kindOfElement(e) === 'other') return;
      e.texts.forEach((text, i) => {
        const source = e.sources?.[i] ?? 'text';
        for (const window of windowsOf(text)) {
          const entry: Entry = { element, text, source, window };
          push(this.byKey, window.key, entry);
          for (const t of new Set(window.tokens)) if (t.length >= 2 && !/^\d/.test(t)) push(this.byToken, t, entry);
        }
      });
    });
  }

  /** Every element that may be this unit, best first. */
  find(u: Unit): Pair[] {
    const best = new Map<number, Pair>();
    const offer = (en: Entry, base: number, how: string) => {
      const e = this.elements[en.element]!;
      const kind = agreement(u.kind, e);
      const size = sizeCheck(u.kind, e.size);
      const score = base * en.window.weight * (isWeak(en.source) ? 0.9 : 1) * kind.factor * size.factor;
      if (score < SHOW || score <= (best.get(en.element)?.score ?? 0)) return;
      best.set(en.element, { element: en.element, score, why: `${label(en.source)} reads "${clip(en.text)}", ${how}.${kind.text}${size.text}` });
    };
    for (const { text, weight } of u.tags) {
      const raw = tidy(text);
      const vs = variantsOf(text, u.kind);
      // one character is a tag only when it is all the text there is
      const tiny = raw.replace(/[^A-Z0-9]/g, '').length < 2;
      for (const v of vs)
        for (const en of this.byKey.get(v.key) ?? []) {
          const cls = en.window.dropped ? kindOfClass(en.window.dropped) : undefined;
          if (cls && cls !== u.kind) continue;
          const on = this.elements[en.element]!.level;
          if (v.storey && (en.window.storey || !on || !isStorey(on, v.storey))) continue;
          if (tiny && en.window.raw !== tidy(en.text)) continue;
          const same = en.window.raw === raw && !en.window.dropped && !en.window.storey;
          const all = same && tidy(en.text) === raw;
          offer(
            en,
            (same ? 1 : v.weight) * weight,
            all
              ? 'the same as the tag'
              : same
                ? `which has the tag ${text} in it`
                : v.storey
                  ? `which is ${text} without the storey`
                  : en.window.storey
                    ? `which is ${text} with a storey in front`
                    : `which is ${text} written another way`,
          );
        }
      const tokens = wordsOf(text).flatMap(tokensOf);
      const seen = new Set<Entry>();
      for (const t of new Set(tokens))
        for (const en of t.length >= 2 && !/^\d/.test(t) ? (this.byToken.get(t) ?? []) : []) {
          if (seen.has(en) || en.window.dropped || en.window.storey) continue;
          seen.add(en);
          const s = likeness(tokens, en.window.tokens);
          if (s >= 0.5 && s < 1) offer(en, (s >= 0.95 ? 0.72 : 0.22 + 0.42 * s) * weight, `which looks like ${text}`);
        }
    }
    const volume = (p: Pair) => this.elements[p.element]!.size.reduce((a, b) => a * b, 1);
    const list = [...best.values()].sort(
      (a, b) => b.score - a.score || Number(!!this.elements[a.element]!.parent) - Number(!!this.elements[b.element]!.parent) || volume(b) - volume(a) || a.element - b.element,
    );
    // several separate elements with the same tag: say so, and leave the choice open
    const top = list[0];
    if (top) {
      const twins = list.filter((p) => p.score > top.score - 0.02 && !this.related(p.element, top.element));
      // a text on many elements is a type or a system, not a tag
      const doubt = twins.length === 2 ? 0.85 : twins.length === 3 ? 0.75 : 0.55;
      if (twins.length > 1) for (const p of twins) Object.assign(p, { score: p.score * doubt, why: `${p.why} ${twins.length} elements carry this tag. Check which one it is.` });
    }
    return list.sort((a, b) => b.score - a.score);
  }

  private related(a: number, b: number): boolean {
    if (a === b) return false;
    const [x, y] = [this.elements[a]!, this.elements[b]!];
    return x.parent === y.id || y.parent === x.id;
  }
}

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
};
const label = (source: string) =>
  source === 'text' ? 'A text on the element' : source === 'Name' ? 'The name' : source === 'ObjectType' || source === 'Type' ? 'The type name' : `"${source}"`;
const clip = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}...` : s);
