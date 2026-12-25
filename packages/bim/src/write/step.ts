/** Writes STEP text (ISO 10303-21): numbered entities, strings in its own escapes, GlobalIds from names. */

export class Ref {
  constructor(readonly n: number) {}
}
/** A value written as it is, such as `.AREA.` or `IFCLABEL('x')`. */
export class Lit {
  constructor(readonly text: string) {}
}
export type Value = Ref | Lit | string | number | null | undefined | readonly Value[];

export const en = (name: string) => new Lit(`.${name}.`);
export const typed = (type: string, v: string | number) => new Lit(`${type.toUpperCase()}(${typeof v === 'number' ? real(v) : quote(v)})`);

export function real(v: number): string {
  if (!Number.isFinite(v)) throw new Error('A length in the room plan is not a number.');
  const s = String(Math.round(v * 1e6) / 1e6 || 0);
  if (/e/.test(s)) return s.replace(/^(-?\d+)(\.\d+)?e([+-]?\d+)$/, (_, a: string, b: string | undefined, c: string) => `${a}${b ?? '.'}E${c}`);
  return s.includes('.') ? s : `${s}.`;
}
/** Characters outside plain ASCII are written as code points, so every reader shows the same text. */
export function quote(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === "'") out += "''";
    else if (ch === '\\') out += '\\\\';
    else if (c >= 32 && c < 127) out += ch;
    else if (c > 0xffff) out += `\\X4\\${c.toString(16).toUpperCase().padStart(8, '0')}\\X0\\`;
    else if (c >= 160) out += `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`;
    else out += ' ';
  }
  return `'${out}'`;
}

function text(v: Value): string {
  if (v === null || v === undefined) return '$';
  if (v instanceof Ref) return `#${v.n}`;
  if (v instanceof Lit) return v.text;
  if (typeof v === 'number') return real(v);
  if (typeof v === 'string') return quote(v);
  return `(${v.map(text).join(',')})`;
}

export class Step {
  private lines: string[] = [];
  private shared = new Map<string, Ref>();
  private ids = new Set<string>();
  constructor(private seed: string) {}

  add(type: string, ...args: Value[]): Ref {
    this.lines.push(`${type.toUpperCase()}(${args.map(text).join(',')})`);
    return new Ref(this.lines.length);
  }
  /** Points, directions and styles that are the same are written once. */
  share(type: string, ...args: Value[]): Ref {
    const key = `${type}(${args.map(text).join(',')})`;
    let r = this.shared.get(key);
    if (!r) this.shared.set(key, (r = this.add(type, ...args)));
    return r;
  }
  /** The same name in the same document always gives the same GlobalId. */
  guid(name: string): string {
    let id = guid(`${this.seed}/${name}`);
    for (let n = 2; this.ids.has(id); n++) id = guid(`${this.seed}/${name}/${n}`);
    this.ids.add(id);
    return id;
  }
  file(name: string, date: string): string {
    return [
      'ISO-10303-21;',
      'HEADER;',
      `FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');`,
      `FILE_NAME(${quote(name)},${quote(date)},(''),(''),'open-line-3d','open-line-3d','');`,
      `FILE_SCHEMA(('IFC4'));`,
      'ENDSEC;',
      'DATA;',
      ...this.lines.map((l, i) => `#${i + 1}=${l};`),
      'ENDSEC;',
      'END-ISO-10303-21;',
      '',
    ].join('\n');
  }
}

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/** 128 bits of a name in the 22 characters IFC uses for a GlobalId. */
export function guid(name: string): string {
  const h = [0x9e3779b9, 0x3c6ef372, 0xdaa66d2b, 0x78dde6e4].map((s) => s >>> 0);
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    h[0] = Math.imul(h[0]! ^ c, 597399067) ^ h[1]!;
    h[1] = Math.imul(h[1]! ^ c, 2869860233) ^ h[2]!;
    h[2] = Math.imul(h[2]! ^ c, 951274213) ^ h[3]!;
    h[3] = Math.imul(h[3]! ^ c, 2716044179) ^ h[0]!;
  }
  for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) {
      let v = h[k]! ^ (h[(k + 1) & 3]! >>> 15);
      v = Math.imul(v ^ (v >>> 16), 2246822507);
      h[k] = (v ^ (v >>> 13)) >>> 0;
    }
  let bits = h.reduce((s, v) => (s << 32n) | BigInt(v >>> 0), 0n);
  let out = '';
  for (let i = 0; i < 22; i++) {
    out = DIGITS[Number(bits & 63n)]! + out;
    bits >>= 6n;
  }
  return out;
}
