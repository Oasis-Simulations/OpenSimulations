/** Which properties of a building element can hold its own equipment tag. */

/** Property names that exporters and offices use for the tag of an element, compared without case, spaces or punctuation. */
const TAG_PROPERTIES = new Set(
  [
    'Mark',
    'Panel Name',
    'Equipment Tag',
    'Equipment ID',
    'Equipment Name',
    'Equipment Number',
    'Equipment No',
    'Equipment Mark',
    'Tag',
    'Tag Number',
    'Tag No',
    'Tag Name',
    'Tag ID',
    'Asset Tag',
    'Asset ID',
    'Asset Identifier',
    'Asset Name',
    'Asset Number',
    'Device Tag',
    'Device ID',
    'Device Name',
    'Unit Tag',
    'Unit Number',
    'Unit ID',
    'Unit Name',
    'Component Name',
    'COBie.Component.Name',
    'COBie.Component.TagNumber',
    'COBie.Component.AssetIdentifier',
    'Identity Mark',
    'Item Tag',
    'KKS',
    'Designation',
    'Label',
    'Name',
    'Reference',
    'Type Mark',
    'Type Comments',
    'Comments',
  ].map(squash),
);
/** Texts that are shared by many elements, or that people fill with other things, are read last. */
const WEAK = new Set(['Reference', 'Type Mark', 'Type Comments', 'Comments', 'Label', 'Name'].map(squash));

export function squash(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}
/** `Panel` and `Supply From` are left out on purpose: they name the panel that feeds the element. */
export const isTagProperty = (name: string) => TAG_PROPERTIES.has(squash(name));
export const isWeak = (name: string) => WEAK.has(squash(name)) || name === 'Type';

const EMPTY = /^(|-+|n\/?a|none|null|undefined|tbd|unnamed|default|0|\?+|<.*>)$/i;
const GUID = /^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f-]{4,}\}?$/i;

/** A text worth keeping: not a placeholder and not a machine id. */
export function useful(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 400 && !EMPTY.test(v.trim()) && !GUID.test(v.trim());
}

/** Collects texts once each, with where they came from; weak ones go to the end. */
export class Texts {
  private seen = new Set<string>();
  private strong: [string, string][] = [];
  private weak: [string, string][] = [];
  add(source: string, value: unknown) {
    if (typeof value === 'number') value = String(value);
    if (!useful(value)) return;
    const v = value.trim();
    // some exporters write the name of a property as its value
    if (this.seen.has(v) || (source !== 'Name' && squash(v) === squash(source))) return;
    this.seen.add(v);
    (isWeak(source) && source !== 'Name' ? this.weak : this.strong).push([source, v]);
  }
  done() {
    const all = [...this.strong, ...this.weak].slice(0, 24);
    return { sources: all.map((x) => x[0]), texts: all.map((x) => x[1]) };
  }
}
