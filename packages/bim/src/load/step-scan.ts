/**
 * Blanks out broken statements before web-ifc sees them. Its reader checks nothing: a missing quote
 * or bracket, an attribute too many a number used twice or a reference to a line that is not there can
 * make it run on for ever, or until it has used up all memory.
 */
const [HASH, SEMI, OPEN, CLOSE, QUOTE, BINARY, SLASH, STAR, EQUALS, COMMA, DOT, DOLLAR, NL] = [35, 59, 40, 41, 39, 34, 47, 42, 61, 44, 46, 36, 10];

const isDigit = (c: number) => c >= 48 && c <= 57;
const isSpace = (c: number) => c === 32 || c === NL || c === 13 || c === 9;
const isWord = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || isDigit(c);

/** @param attributes how many attributes an entity has, by its name in capitals. Undefined when not known. */
export function dropBroken(input: Uint8Array, attributes: (name: string) => number | undefined = () => undefined): { bytes: Uint8Array; dropped: number } {
  const n = input.length;
  let bytes = input;
  let dropped = 0;
  const blank = (from: number, to: number) => {
    // the caller's file is never changed
    if (bytes === input) bytes = input.slice();
    bytes.fill(32, from, to);
  };
  const skip = (i: number) => {
    for (;;) {
      while (i < n && isSpace(bytes[i]!)) i++;
      if (bytes[i] !== SLASH || bytes[i + 1] !== STAR) return i;
      i += 2;
      while (i < n && !(bytes[i] === STAR && bytes[i + 1] === SLASH)) i++;
      i += 2;
    }
  };
  const digits = (i: number) => {
    while (isDigit(bytes[i]!)) i++;
    return i;
  };
  const word = (i: number) => {
    while (isWord(bytes[i]!)) i++;
    return i;
  };
  /** The place after `#123 =`, or -1. */
  const afterHead = (i: number) => {
    if (bytes[i] !== HASH || !isDigit(bytes[i + 1]!)) return -1;
    const k = skip(digits(i + 1));
    return bytes[k] === EQUALS ? skip(k + 1) : -1;
  };
  /** The place after one value that is no list, or -1. */
  const value = (i: number): number => {
    const c = bytes[i]!;
    if (c === HASH) return isDigit(bytes[i + 1]!) ? digits(i + 1) : -1;
    if (c === DOLLAR || c === STAR) return i + 1;
    if (c === QUOTE || c === BINARY) {
      for (let k = i + 1; k < n; k++) {
        if (bytes[k] === NL && afterHead(k + 1) >= 0) return -1;
        if (bytes[k] !== c) continue;
        if (bytes[k + 1] === c) k++;
        else return k + 1;
      }
      return -1;
    }
    if (c === DOT) {
      const k = word(i + 1);
      return k > i + 1 && bytes[k] === DOT ? k + 1 : -1;
    }
    let k = c === 43 || c === 45 ? i + 1 : i;
    if (!isDigit(bytes[k]!)) return -1;
    k = digits(k);
    if (bytes[k] === DOT) k = digits(k + 1);
    if (bytes[k] === 69 || bytes[k] === 101) {
      k = bytes[k + 1] === 43 || bytes[k + 1] === 45 ? k + 2 : k + 1;
      if (!isDigit(bytes[k]!)) return -1;
      k = digits(k);
    }
    return k;
  };
  let size = 0;
  let stars = 0;
  /** The place after `( ... )`, or -1. Leaves the number of values in `size`, and how many of them are `*`. */
  const list = (i: number): number => {
    if (bytes[i] !== OPEN) return -1;
    let depth = 1;
    let k = skip(i + 1);
    size = bytes[k] === CLOSE ? 0 : 1;
    stars = 0;
    let fresh = true;
    for (;;) {
      // a value, unless a list has just been opened and is empty
      if (!(fresh && bytes[k] === CLOSE)) {
        if (isWord(bytes[k]!) && !isDigit(bytes[k]!)) {
          k = skip(word(k));
          if (bytes[k] !== OPEN) return -1;
        }
        if (bytes[k] === OPEN) {
          if (++depth > 64) return -1;
          k = skip(k + 1);
          fresh = true;
          continue;
        }
        if (depth === 1 && bytes[k] === STAR) stars++;
        k = value(k);
        if (k < 0) return -1;
        k = skip(k);
      }
      while (bytes[k] === CLOSE) {
        k = skip(k + 1);
        if (--depth === 0) return k;
      }
      if (bytes[k] !== COMMA) return -1;
      if (depth === 1) size++;
      k = skip(k + 1);
      fresh = false;
    }
  };
  const kinds = new Map<number, { expected: number | undefined; uses: number; wrong: [number, number][] }>();
  /** Remembers a statement whose number of attributes is not the one its entity has. */
  const checkSize = (start: number, name: number, nameEnd: number, end: number) => {
    let hash = 0;
    for (let k = name; k < nameEnd; k++) hash = (Math.imul(hash, 31) + (bytes[k]! & 0xdf)) | 0;
    let kind = kinds.get(hash);
    if (!kind) kinds.set(hash, (kind = { expected: attributes(String.fromCharCode(...bytes.subarray(name, nameEnd)).toUpperCase()), uses: 0, wrong: [] }));
    kind.uses++;
    // `*` stands for an attribute that is worked out, and the tables leave those out
    if (kind.expected !== undefined && kind.expected !== size && kind.expected !== size - stars) kind.wrong.push([start, end]);
  };
  /** The place after the end sign of a whole statement, or -1. */
  const statement = (i: number): number => {
    let k = afterHead(i);
    if (k < 0) return -1;
    const many = bytes[k] === OPEN;
    if (many) k = skip(k + 1);
    let name = k;
    let nameEnd = k;
    do {
      name = k;
      nameEnd = word(k);
      if (nameEnd === k) return -1;
      k = list(skip(nameEnd));
      if (k < 0) return -1;
    } while (many && bytes[k] !== CLOSE);
    if (many) k = skip(k + 1);
    if (bytes[k] !== SEMI) return -1;
    if (!many) checkSize(i, name, nameEnd, k + 1);
    return k + 1;
  };

  // the numbers in use, one bit each, in pages that are made when a number falls into them
  const pages = new Map<number, Uint8Array>();
  const has = (id: number) => ((pages.get(id >>> 16)?.[(id & 0xffff) >> 3] ?? 0) & (1 << (id & 7))) !== 0;
  const take = (id: number) => {
    let p = pages.get(id >>> 16);
    if (!p) pages.set(id >>> 16, (p = new Uint8Array(8192)));
    p[(id & 0xffff) >> 3]! |= 1 << (id & 7);
  };
  const free = (id: number) => {
    const p = pages.get(id >>> 16);
    if (p) p[(id & 0xffff) >> 3]! &= ~(1 << (id & 7));
  };
  /** The number after the `#` at `i`. */
  const numberAt = (i: number) => {
    let id = 0;
    for (let k = i + 1; isDigit(bytes[k]!); k++) id = id * 10 + bytes[k]! - 48;
    return id;
  };

  const start = dataStart(input);
  for (let i = start; ; ) {
    i = skip(i);
    if (i >= n) break;
    const end = statement(i);
    if (end > 0) {
      const id = numberAt(i);
      // web-ifc keeps a number in 32 bits, so a larger one would stand for another line
      if (id > 0xffffffff || has(id)) {
        blank(i, end);
        dropped++;
      } else take(id);
      i = end;
      continue;
    }
    const w = /^(ENDSEC|DATA|END-ISO-10303-21)\s*;/.exec(String.fromCharCode(...bytes.subarray(i, i + 40)));
    if (w) {
      i += w[0].length;
      continue;
    }
    // go on at the next statement, on a line of its own or after an end sign
    let k = i + 1;
    while (k < n) {
      if (bytes[k] !== NL && bytes[k] !== SEMI) {
        k++;
        continue;
      }
      const next = skip(k + 1);
      if (afterHead(next) >= 0 || (bytes[next] === 69 && bytes[next + 1] === 78)) break;
      // what was skipped is blank, and looking at it again for each of a million empty lines would take hours
      k = Math.max(k + 1, next);
    }
    k = Math.min(n, k + 1);
    blank(i, k);
    dropped++;
    i = k;
  }
  for (const { uses, wrong } of kinds.values()) {
    // an exporter that always writes an entity its own way is not damage
    if (wrong.length > 2 && wrong.length * 2 > uses) continue;
    for (const [from, to] of wrong) {
      if (bytes[from] !== HASH) continue;
      free(numberAt(from));
      blank(from, to);
      dropped++;
    }
  }
  // references to lines that are not in the file
  let head = true;
  for (let i = skip(start); i < n; ) {
    const c = bytes[i]!;
    if (c === QUOTE || c === BINARY) {
      for (i++; i < n && bytes[i] !== c; i++);
      i++;
    } else if (c === SLASH) i = Math.max(i + 1, skip(i));
    else if (c === HASH) {
      const end = digits(i + 1);
      const id = numberAt(i);
      if (!head && (id > 0xffffffff || !has(id))) {
        blank(i, end);
        bytes[i] = DOLLAR;
        dropped++;
      }
      head = false;
      i = end;
    } else {
      if (c === SEMI) head = true;
      i++;
    }
  }
  return { bytes, dropped };
}

/** The place after `DATA;`. The header may have the same word in a text or a comment. */
function dataStart(b: Uint8Array): number {
  const at = dataAfter(b, true);
  // a text in the header that never ends hides the rest of the file
  return at < 0 ? dataAfter(b, false) : at;
}
function dataAfter(b: Uint8Array, texts: boolean): number {
  for (let i = 0; i + 5 < b.length; i++) {
    if (texts && b[i] === QUOTE) {
      for (i++; i < b.length && b[i] !== QUOTE; i++);
      continue;
    }
    if (texts && b[i] === SLASH && b[i + 1] === STAR) {
      for (i += 2; i < b.length && !(b[i] === STAR && b[i + 1] === SLASH); i++);
      i++;
      continue;
    }
    if (b[i] !== 68 || b[i + 1] !== 65 || b[i + 2] !== 84 || b[i + 3] !== 65) continue;
    let k = i + 4;
    while (k < b.length && isSpace(b[k]!)) k++;
    if (b[k] === SEMI && (i === 0 || isSpace(b[i - 1]!) || b[i - 1] === SEMI)) return k + 1;
  }
  return texts ? -1 : b.length;
}
