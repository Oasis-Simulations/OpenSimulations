/**
 * What another system may send. The document model never believes more than it can check: names of
 * colours are looked up, and a label may not say that something is safe or dead.
 */
import { z } from 'zod';
import type { ReadingTimes } from './contracts';
import { stateWord } from './mistakes';

const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Words that state a condition of safety or energy. A tag with such a word beside a live breaker is
 * the one mistake this software must never help to make, whoever wrote it.
 */
const CLAIMS = [
  /\b(un)?safe(ly)?\b/,
  /\bisolat(ed|ion|e)\b/,
  /\bdead\b/,
  /\bde ?energi[sz](ed|e)\b/,
  /\benergi[sz]ed\b/,
  /\bnot live\b|\blive\b/,
  /\b(all|line|circuit|area) clear(ed)?\b|\bclear(ed)?\b/,
  /\bverified\b|\bproven\b|\btested\b/,
  /\bzero (energy|volts?|voltage|state)\b|\bno (energy|volts?|voltage|power)\b|\babsence of voltage\b|\b0 ?v(olts?)?\b/,
  /\block(ed)? ?out\b|\btag(ged)? ?out\b|\bloto (complete|completed|done|ok|applied|on)\b|\blocked( off)?\b/,
  /\b(ok|okay|ready|good) to (work|touch|enter|open)\b|\bcleared for work\b|\bgrounded\b|\bearthed\b/,
  /\b(powered|switched|power|turned) (off|down)\b/,
];

/** ticks, thumbs and green lights say the same without a word */
const CHECK_MARKS = /[\u2611\u2713\u2714\u2705\u{1f44d}\u{1f197}\u{1f7e2}\u{1f7e9}\u{1f512}]/u;

/** The words of a text without case, accents and separators, so that `De_Energized` and `DE-ENERGIZED` are one thing. */
function plain(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ​-‏⁠﻿]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
/** True when a label states a condition of safety or energy. */
export function claimsSafety(text: string): boolean {
  if (CHECK_MARKS.test(text)) return true;
  const t = plain(text);
  // letters set apart: "S A F E", "D.E.A.D"
  const tight = / /.test(t) && t.split(' ').every((w) => w.length === 1) ? t.replace(/ /g, '') : t;
  // and written together or with figures for letters
  const joined = t.replace(/ /g, '');
  return (
    CLAIMS.some((c) => c.test(t) || c.test(tight)) ||
    /deenergi[sz]ed|zeroenergy|lockedout|lotocomplete|isolated|(is|not|now|made|all)safe|safe(2|to)|5afe|s4fe|saf3|d3ad|de4d/.test(joined)
  );
}

/**
 * The nouns that a reference may start with. `NO` only with its full stop or a number sign, because
 * "NO 480" beside a breaker reads as "no 480 volts here". People leave the full stop in or out as they
 * like, so behind it only a number of one or two figures may stand: no voltage of a power system and no nought.
 */
const REFERENCE_NOUN = '(?:JOB|WO|ORDER|PERMIT|ZONE|AREA|PLAN|PROJECT|TAG|REF)';
/** Figures in groups, with one letter in front or behind at the most. More letters make words: `D3AD`, `0FF`, `C01D`. */
const REFERENCE_CODE = /^([A-Z]?)[-.]?(\d+(?:[-/.]\d+){0,3})([A-Z]?)$/i;
const REFERENCE = new RegExp(`^(?:${REFERENCE_NOUN}(?:\\. ?| ?#| |[-/])|NO(?:\\. ?| ?#)(?=[1-9]\\d?$))(\\S+)$|^${REFERENCE_NOUN}(\\d\\S*)$`, 'i');

/**
 * True when a text from another system is a reference and nothing else: `JOB 4711`, `WO-118`,
 * `ZONE B2`, `PERMIT 2026-114`. Only such a text may stand in the room, on the drawing, on a tag or in
 * an export. This is a list of what may pass, because no list of forbidden words is ever complete:
 * `OFF`, `COLD` and `SPANNUNGSFREI` say as much beside a live breaker as `DEAD` does.
 */
export function isReference(text: string): boolean {
  const m = REFERENCE.exec(text);
  const code = m && REFERENCE_CODE.exec(m[1] ?? m[2]!);
  if (!code) return false;
  const [, before, figures, after] = code as unknown as [string, string, string, string];
  // a letter beside noughts is a word or a reading: G0, 0N, 0K, 0V. So is a V behind any number.
  const noughts = (part: string) => /^0+$/.test(part);
  const groups = figures.split(/[-/.]/);
  return !(before && after) && !(before && noughts(groups[0]!)) && !(after && noughts(groups.at(-1)!)) && !/v/i.test(after);
}

// ------------------------------------------------------------------ colours

/** The CSS colour names, as hex. */
const NAMED: Readonly<Record<string, string>> = Object.fromEntries(
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
    .split(' ')
    .reduce<string[][]>((pairs, w, i) => (i % 2 ? pairs[pairs.length - 1]!.push(w) : pairs.push([w]), pairs), []) as [string, string][],
);

/** A colour as OKLab, where equal distances look about equally different. Null when it is not a hex colour or a CSS name. */
function oklab(color: string): [number, number, number] | null {
  const c = color.toLowerCase();
  let hex = c.startsWith('#') ? c.slice(1) : Object.hasOwn(NAMED, c) ? NAMED[c]! : '';
  if (hex.length === 3) hex = [...hex].map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/.test(hex)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** The colours of the states: live, de-energized, backfed. They carry a meaning, so nobody else may use them. */
export const STATE_COLORS = { live: '#d9291c', dead: '#1e8e4e', backfeed: '#e88b00' } as const;
/** with the turn of the hue, in degrees, inside which another colour is read as this one; amber runs on into gold */
const RESERVED = (
  [
    ['live', 30],
    ['dead', 30],
    ['backfeed', 38],
  ] as const
).map(([k, turn]) => ({ lab: oklab(STATE_COLORS[k])!, turn }));

/**
 * Whether a colour can be read as one of the state colours. Hue counts, brightness hardly does: a
 * light green or a dark green on a tag is still "the green one".
 */
export function looksLikeState(color: string): boolean {
  const c = oklab(color);
  if (!c) return false;
  const chroma = Math.hypot(c[1], c[2]);
  if (chroma < 0.045) return false;
  return RESERVED.some(({ lab: s, turn: limit }) => {
    const turn = Math.abs(((Math.atan2(c[2], c[1]) - Math.atan2(s[2], s[1])) * 180) / Math.PI);
    const near = Math.hypot((c[0] - s[0]) * 0.3, c[1] - s[1], c[2] - s[2]) < 0.09;
    return near || Math.min(turn, 360 - turn) < limit;
  });
}

// ------------------------------------------------------------------ the message

const fields = {
  // people write `de-energized`, and nobody may have to guess what this format calls it
  state: z.preprocess(stateWord, z.enum(['energized', 'dead', 'unknown'])),
  position: z.enum(['open', 'closed', 'tripped', 'racked-out']),
  lockCount: z.number().int().min(0).max(999),
  label: z
    .string()
    .max(24)
    .refine((s) => !CONTROL.test(s), 'has control characters')
    .refine((s) => !claimsSafety(s), 'states a condition of safety or energy. A label may name a job, a zone or a permit, not a state'),
  // the value ends up in a style, so nothing with brackets or a url may pass
  color: z
    .string()
    .max(24)
    .refine((s) => oklab(s) !== null, 'is not a hex colour or a CSS colour name')
    .refine((s) => !looksLikeState(s), 'is too near to the red, green or orange of the states. Use another colour, for example a blue'),
  at: z.iso.datetime({ offset: true }),
};

/** One item of a message. `null` takes a value back. `null` for a whole item gives it back to the model. */
export const ExternalPatchSchema = z
  .object({
    state: fields.state.nullable().optional(),
    position: fields.position.nullable().optional(),
    lockCount: fields.lockCount.nullable().optional(),
    label: fields.label.nullable().optional(),
    color: fields.color.nullable().optional(),
    at: fields.at.nullable().optional(),
  })
  .strict();
export type ExternalPatch = z.infer<typeof ExternalPatchSchema> & { stale?: boolean; times?: ReadingTimes };
export type ExternalPatches = Record<string, ExternalPatch | null>;

const itemId = z.string().min(1).max(64);
export const ExternalPatchesSchema = z.record(itemId, ExternalPatchSchema.nullable());
/** The same with the mark that this side puts on old readings. */
const ms = z.object({ position: z.number().optional(), state: z.number().optional() }).strict();
export const AgedPatchesSchema = z.record(itemId, ExternalPatchSchema.extend({ stale: z.boolean().optional(), times: ms.extend({ before: ms.optional() }).optional() }).nullable());
