/** What the address of an embed asks for. */
import { parseOrigins } from './protocol';

export type Panes = 'both' | 'drawing' | 'room';
export const CONTROLS = ['item', 'room', 'clock', 'procedure'] as const;
export type EmbedControl = (typeof CONTROLS)[number];

export interface EmbedParams {
  panes: Panes;
  controls: ReadonlySet<EmbedControl>;
  sample: string | null;
  src: string | null;
  procedure: string | null;
  select: string | null;
  origins: string[];
  originGiven: boolean;
}

export function isEmbed(q: URLSearchParams): boolean {
  return q.get('embed') === '1';
}

export function readEmbedParams(q: URLSearchParams): EmbedParams {
  const p = q.get('panes');
  const c = q.get('controls');
  // `inspector` is the older word for the panel of the selected item
  const asked = c === null ? ['item', 'room'] : c.split(',').map((x) => x.trim().replace(/^inspector$/, 'item'));
  return {
    panes: p === 'drawing' || p === 'room' ? p : 'both',
    controls: new Set(CONTROLS.filter((x) => asked.includes(x))),
    sample: q.get('sample'),
    src: q.get('src'),
    procedure: q.get('procedure'),
    select: q.get('select'),
    origins: parseOrigins(q.getAll('origin')),
    originGiven: q.has('origin'),
  };
}

export interface EmbedChoice {
  base: string;
  sample: string;
  src: string;
  panes: Panes;
  controls: readonly EmbedControl[];
  origin: string;
}
/** The address for an iframe. */
export function embedUrl(c: EmbedChoice): string {
  const u = new URL(c.base);
  u.hash = '';
  u.search = '';
  const parts: [string, string][] = [['embed', '1']];
  if (c.src) parts.push(['src', c.src]);
  else parts.push(['sample', c.sample]);
  if (c.panes !== 'both') parts.push(['panes', c.panes]);
  if ([...c.controls].sort().join() !== 'item,room') parts.push(['controls', c.controls.length ? c.controls.join(',') : 'none']);
  const page = parseOrigins([c.origin])[0];
  if (page) parts.push(['origin', page]);
  // commas stay readable; everything else is encoded
  u.search = parts.map(([k, v]) => `${k}=${encodeURIComponent(v).replaceAll('%2C', ',')}`).join('&');
  return u.href;
}

export function iframeCode(url: string): string {
  return `<iframe\n  src="${url.replaceAll('&', '&amp;')}"\n  title="Electrical one-line and 3D room"\n  style="width: 100%; height: 640px; border: 0"\n></iframe>`;
}
