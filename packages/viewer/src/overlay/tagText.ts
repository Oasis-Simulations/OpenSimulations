/** What stands on a tag: as a page element, and painted into an exported picture. */
import { TONES, type NodeView } from '@openline3d/session';
import { hasFeed } from './rank';
import { markOf, type Shown } from './tones';

/** The one word for what is live because power comes to it from behind. The drawing and the panel say the same. */
export const BACKFED = 'Backfed from the load side';
const wordOf = (v: Pick<Shown, 'tone' | 'lineState' | 'loadBackfed'>): string => {
  if (markOf(v) === 'backfeed') return BACKFED;
  return v.loadBackfed ? `Line side live. ${BACKFED}` : TONES[v.tone].word;
};
const positionWord = (p: NonNullable<Shown['position']>) => p.charAt(0).toUpperCase() + p.slice(1).replace(/-/g, ' ');
/** The words for the state of an item. The model says so, not a test at the equipment. */
export function stateWords(v: Pick<Shown, 'tone' | 'said' | 'position' | 'positionKnown' | 'lineup' | 'lineState' | 'loadBackfed'>): string {
  const word =
    v.lineup && v.tone === 'split'
      ? 'Partly live'
      : v.tone === 'dead'
        ? v.said === 'model'
          ? `${TONES.dead.word} in the model`
          : `Reported ${TONES.dead.word.toLowerCase()}`
        : wordOf(v);
  if (v.position === null) return word;
  const pos = positionWord(v.position);
  return v.positionKnown ? `${pos}. ${word}` : `Last known: ${pos.toLowerCase()}. ${word}`;
}
/** A count that somebody else reports. It says how many, and nothing about what that means. */
export const lockWords = (n: number) => `${n} ${n === 1 ? 'lock' : 'locks'} reported`;
export const STALE_WORDS = 'Old reading';
export const CLASH_WORDS = 'Does not match the model';

/** The same marks as on the equipment: full, hollow, half, barred, dotted. */
const GLYPH: Readonly<Record<NodeView['tone'], string>> = {
  live: '<rect x="1" y="1" width="10" height="10" fill="currentColor"/>',
  dead: '<rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2"/>',
  split: '<rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2"/><rect x="1" y="1" width="10" height="5" fill="currentColor"/>',
  backfeed: '<path d="M1 11V7l6-6h4L1 11zM7 11h4V7z" fill="currentColor"/>',
  unknown: '<rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="2 2"/>',
};
const LOCK =
  '<svg viewBox="0 0 12 12" width="10" height="10"><path d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="2" y="5.5" width="8" height="5.5" fill="currentColor"/></svg>';
const CLASH =
  '<svg viewBox="0 0 12 12" width="11" height="11"><path d="M6 .8 11.6 11H.4z" fill="#f2b81c"/><path d="M6 4.2v3.4M6 8.6v1.2" stroke="#1a1c1e" stroke-width="1.3"/></svg>';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** On a dark chip the tone colours need to be lighter than on paper. */
const ON_DARK: Readonly<Record<NodeView['tone'], string>> = { live: '#ff6a5c', dead: '#5fd291', split: '#ff6a5c', backfeed: '#ffb340', unknown: '#c3c8cb' };

const FED = { energized: 'Energized', dead: TONES.dead.word, unknown: TONES.unknown.word } as const;
/** What the line of the feed says for itself: its own word, and never the one of the model. `strong`: there is room for all of it. */
function fedWord(v: Shown, strong: boolean): string | null {
  const said = v.fed ? [v.fed.state && FED[v.fed.state], v.fed.position && !v.stale && positionWord(v.fed.position)].filter((x) => !!x) : [];
  const word = said.length > 1 && strong ? `${said[0]}, ${String(said[1]).toLowerCase()}` : said[0];
  return [v.label, !v.label || strong ? word : null].filter(Boolean).join(', ') || null;
}
/** The state that is shown is the one of the model. It stands in words where the feed says something else. */
function shownWord(v: Shown, strong: boolean): string | null {
  if (strong) return stateWords(v);
  if (!v.fed?.state) return null;
  const mark = markOf(v);
  const same = v.fed.state === 'energized' ? mark !== 'dead' && mark !== 'unknown' : v.fed.state === mark;
  return same ? null : stateWords({ ...v, position: null });
}

export function tagHtml(tag: string, v: Shown | null, strong: boolean, hint = ''): string {
  // the sign beside the name is the state, so a person who hears the tag hears the words for it
  const head = v && shownWord(v, strong);
  const say = v && !head ? ` role="img" aria-label="${esc(stateWords(v))}"` : ' aria-hidden="true"';
  const g = v ? `<svg${say} viewBox="0 0 12 12" width="10" height="10" style="color:${ON_DARK[markOf(v)]}">${GLYPH[markOf(v)]}</svg>` : '';
  let out = `<p>${g}<b>${esc(tag)}</b>`;
  if (head) out += `<span>${esc(head)}</span>`;
  out += '</p>';
  if (v && hasFeed(v)) {
    const tint = v.color && CSS.supports('color', v.color) ? ` style="border-left-color:${esc(v.color)}"` : '';
    const word = fedWord(v, strong);
    out += `<p class="feed"${tint}><em>FEED</em>${word ? `<span>${esc(word)}</span>` : ''}${v.lockCount > 0 ? `<span>${LOCK}${lockWords(v.lockCount)}</span>` : ''}${v.stale ? `<span>${STALE_WORDS}</span>` : ''}${v.conflict ? `<span>${CLASH}${CLASH_WORDS}</span>` : ''}</p>`;
  }
  return hint ? `${out}<p class="hint">${esc(hint)}</p>` : out;
}

export interface Painted {
  text: string;
  view: Shown | null;
  strong: boolean;
  shown: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  /** from the tag to its item, in pixels */
  line: readonly [number, number, number, number] | null;
}
const BOLD = '600 12px system-ui, sans-serif';
const PLAIN = '400 12px system-ui, sans-serif';
const SMALL = '400 11px system-ui, sans-serif';
const feedLine = (v: Shown, strong: boolean) =>
  ['FEED', fedWord(v, strong), v.lockCount > 0 ? lockWords(v.lockCount) : null, v.stale ? STALE_WORDS : null, v.conflict ? CLASH_WORDS : null].filter(Boolean).join('  ');
/** height of a line of the page */
const LINE = 15;
/** The name in lines, broken where the page breaks it: only when it alone is wider than the tag. */
export function nameLines(g: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>, t: Pick<Painted, 'text' | 'view' | 'w'>): string[] {
  g.font = BOLD;
  const room = t.w - (t.view ? 28 : 14);
  // the letters of the picture can be a little wider than those of the page
  if (g.measureText(t.text).width <= room * 1.1) return [t.text];
  const out = [''];
  for (const c of t.text) {
    const longer = out[out.length - 1]! + c;
    if (longer.length > 1 && g.measureText(longer).width > room) out.push(c);
    else out[out.length - 1] = longer;
  }
  return out;
}
function widthOf(g: CanvasRenderingContext2D, t: Pick<Painted, 'view' | 'strong'>, lines: readonly string[]): number {
  g.font = BOLD;
  let w = (t.view ? 21 : 7) + Math.max(...lines.map((l) => g.measureText(l).width)) + 7;
  if (!t.view) return w;
  const head = lines.length === 1 && shownWord(t.view, t.strong);
  if (head) {
    g.font = PLAIN;
    w += g.measureText(head).width + 7;
  }
  if (!hasFeed(t.view)) return w;
  g.font = SMALL;
  return Math.max(w, g.measureText(feedLine(t.view, t.strong)).width + 17);
}
/** Draw the tags onto a picture, for the screenshot. `k` is the pixels of the picture for one of the page. */
export function paintTags(g: CanvasRenderingContext2D, tags: readonly Painted[], k: number): void {
  g.save();
  g.scale(k, k);
  g.textBaseline = 'middle';
  for (const t of [...tags].sort((a, b) => Number(a.strong) - Number(b.strong))) {
    if (!t.shown) continue;
    // the letters of the picture can be wider than those of the page
    const lines = nameLines(g, t);
    const w = Math.max(t.w, widthOf(g, t, lines));
    const more = (lines.length - 1) * LINE;
    const h = Math.max(t.h, 21 + more + (t.view && hasFeed(t.view) ? 21 : 0));
    const x = t.x - w / 2;
    const y = t.y - h;
    if (t.line) {
      const [x0, y0, x1, y1] = t.line;
      for (const [color, width] of [
        ['#181d20', 4],
        ['#fbfcfa', 1.5],
      ] as const) {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
    }
    g.fillStyle = 'rgba(24,29,32,0.92)';
    g.beginPath();
    g.roundRect(x, y, w, h, 3);
    g.fill();
    const mid = y + 10.5;
    const v = t.view;
    if (v) glyph(g, markOf(v), x, mid + more / 2);
    g.fillStyle = '#f5f6f5';
    g.font = BOLD;
    const at = x + (v ? 21 : 7);
    lines.forEach((l, i) => g.fillText(l, at, mid + i * LINE));
    if (!v) continue;
    const head = lines.length === 1 && shownWord(v, t.strong);
    if (head) {
      const name = g.measureText(t.text).width;
      g.font = PLAIN;
      g.fillText(head, at + name + 7, mid);
    }
    if (hasFeed(v)) {
      g.font = SMALL;
      g.fillText(feedLine(v, t.strong), x + 10, y + 31 + more);
    }
  }
  g.restore();
}
function glyph(g: CanvasRenderingContext2D, tone: Shown['tone'], x: number, mid: number): void {
  g.fillStyle = g.strokeStyle = ON_DARK[tone];
  g.lineWidth = 1.7;
  if (tone === 'live' || tone === 'backfeed') g.fillRect(x + 7, mid - 4.5, 9, 9);
  else {
    if (tone === 'unknown') g.setLineDash([2, 2]);
    g.strokeRect(x + 7.8, mid - 3.7, 7.4, 7.4);
    g.setLineDash([]);
  }
  if (tone === 'split') g.fillRect(x + 7, mid - 4.5, 9, 4.5);
  if (tone !== 'backfeed') return;
  g.strokeStyle = '#181d20';
  g.beginPath();
  g.moveTo(x + 7, mid + 1.5);
  g.lineTo(x + 13, mid - 4.5);
  g.moveTo(x + 10, mid + 4.5);
  g.lineTo(x + 16, mid - 1.5);
  g.stroke();
}

export const NOTICE = 'Model, not a measurement';
/** Every picture that leaves the program carries this, for it will be read without the program. */
export function paintNotice(g: CanvasRenderingContext2D, width: number, height: number, k: number): void {
  g.save();
  g.scale(k, k);
  g.font = '600 12px system-ui, sans-serif';
  g.textBaseline = 'middle';
  const w = g.measureText(NOTICE).width + 16;
  const [x, y] = [8, height / k - 30];
  g.fillStyle = 'rgba(247,248,247,0.94)';
  g.fillRect(x, y, Math.min(w, width / k - 16), 22);
  g.fillStyle = '#15181b';
  g.fillText(NOTICE, x + 8, y + 11.5, width / k - 32);
  g.restore();
}
