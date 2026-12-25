/** The size of a PNG, JPEG or WebP from its first bytes, so that a huge one is refused before it is unpacked. */
export function pictureSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (b.length > 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = v.getUint32(12);
    if (kind === 0x56503858) return { w: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), h: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (kind === 0x5650384c) return { w: 1 + (v.getUint32(21, true) & 0x3fff), h: 1 + ((v.getUint32(21, true) >>> 14) & 0x3fff) };
    if (kind === 0x56503820) return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    return null;
  }
  if (b.length < 4 || v.getUint16(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1]!;
    if (m === 0xff) i++;
    else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: v.getUint16(i + 5), w: v.getUint16(i + 7) };
    else i += m === 0x01 || (m >= 0xd0 && m <= 0xd8) ? 2 : 2 + v.getUint16(i + 2);
  }
  return null;
}

/** The first bytes of a `data:` address. A picture says its size within them. */
export function fromDataUrl(url: string): Uint8Array {
  const at = url.indexOf(',') + 1;
  if (!at || !/;base64,$/i.test(url.slice(0, at))) return new Uint8Array();
  try {
    // whole groups of four letters
    return Uint8Array.from(atob(url.slice(at, at + 262_144)), (c) => c.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}
