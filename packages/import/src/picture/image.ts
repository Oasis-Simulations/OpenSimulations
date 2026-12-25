/** Pictures: what is in the file, and how to cut it for a model that sees only so many pixels. */
import { ImportError, LIMITS } from '../limits';

export type MediaType = 'image/png' | 'image/jpeg' | 'image/webp';
export interface Size {
  w: number;
  h: number;
}
export interface Cut {
  /** place in the whole picture, in its pixels */
  x: number;
  y: number;
  w: number;
  h: number;
  /** the size it is sent at */
  sent: Size;
}
export interface Picture extends Size {
  /** false in Node, where there is no canvas: the file can only go as it is */
  cuts: boolean;
  get(cut: Cut): Promise<{ type: MediaType; data: string }>;
}

/** Longest edge and number of 28 px patches that the model takes without shrinking the picture. */
const EDGE = 2576;
const PATCHES = 4784;
/** bytes of one picture before it is written as text */
const BYTES = 3_700_000;

/** The size of a picture from its first bytes, so that a bomb is refused before it is unpacked. */
export function pictureSize(b: Uint8Array): (Size & { type: MediaType }) | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && v.getUint32(0) === 0x89504e47) return { type: 'image/png', w: v.getUint32(16), h: v.getUint32(20) };
  if (b.length > 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = v.getUint32(12);
    if (kind === 0x56503858) return { type: 'image/webp', w: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), h: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (kind === 0x5650384c) {
      const n = v.getUint32(21, true);
      return { type: 'image/webp', w: 1 + (n & 0x3fff), h: 1 + ((n >>> 14) & 0x3fff) };
    }
    if (kind === 0x56503820) return { type: 'image/webp', w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    return null;
  }
  if (b.length > 4 && v.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]!;
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', h: v.getUint16(i + 5), w: v.getUint16(i + 7) };
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) i += 2;
      else i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}

/** Python's round, which the service uses: an exact half goes to the even neighbour. */
const even = (x: number) => (Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x));

/** The size the service shrinks a picture to. Places come back in these pixels. */
export function seenSize(w: number, h: number): Size {
  const fits = (a: number, b: number) => Math.ceil(a / 28) * 28 <= EDGE && Math.ceil(b / 28) * 28 <= EDGE && Math.ceil(a / 28) * Math.ceil(b / 28) <= PATCHES;
  if (fits(w, h)) return { w, h };
  if (h > w) {
    const r = seenSize(h, w);
    return { w: r.h, h: r.w };
  }
  let lo = 1;
  let hi = w;
  while (lo + 1 < hi) {
    const m = (lo + hi) >> 1;
    if (fits(m, Math.max(even((m * h) / w), 1))) lo = m;
    else hi = m;
  }
  return { w: lo, h: Math.max(even((lo * h) / w), 1) };
}

/** The whole picture first, then close views with some overlap when small letters would be lost. */
export function plan(p: Size & { cuts: boolean }, most = 6): Cut[] {
  const whole: Cut = { x: 0, y: 0, w: p.w, h: p.h, sent: seenSize(p.w, p.h) };
  if (!p.cuts || whole.sent.w >= 0.8 * p.w) return [whole];
  let best: { cuts: Cut[]; scale: number } = { cuts: [], scale: 0 };
  for (let cols = 1; cols <= most; cols++)
    for (let rows = 1; cols * rows <= most; rows++) {
      if (cols * rows === 1) continue;
      const w = Math.min(p.w, Math.ceil((p.w / cols) * (cols > 1 ? 1.14 : 1)));
      const h = Math.min(p.h, Math.ceil((p.h / rows) * (rows > 1 ? 1.14 : 1)));
      const sent = seenSize(w, h);
      const scale = sent.w / w;
      if (scale < best.scale * 1.05 && !(scale >= best.scale && cols * rows < best.cuts.length)) continue;
      const cuts: Cut[] = [];
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
          cuts.push({ x: cols > 1 ? Math.round((c * (p.w - w)) / (cols - 1)) : 0, y: rows > 1 ? Math.round((r * (p.h - h)) / (rows - 1)) : 0, w, h, sent });
      best = { cuts, scale };
    }
  return [whole, ...best.cuts];
}

function base64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export const canDraw = () => typeof document !== 'undefined' && typeof createImageBitmap === 'function';

export async function openPicture(data: ArrayBuffer): Promise<Picture> {
  const bytes = new Uint8Array(data);
  const size = pictureSize(bytes);
  if (!size || !(size.w > 0 && size.h > 0)) throw new ImportError('broken', 'This picture cannot be opened. Use a PNG, JPG or WebP file.');
  if (size.w * size.h > LIMITS.pixels)
    throw new ImportError(
      'too-large',
      `This picture has ${Math.round((size.w * size.h) / 1e6)} million pixels. The limit is ${LIMITS.pixels / 1e6} million. Save it smaller and try again.`,
    );
  if (Math.min(size.w, size.h) < 200) throw new ImportError('too-small', 'This picture is too small to read. Use one with at least 1500 pixels on its long side.');
  if (!canDraw()) {
    if (bytes.length > BYTES) throw new ImportError('too-large', 'This picture is too large to send as it is. Open it in the browser app, or save it under 3.7 MB.');
    return { w: size.w, h: size.h, cuts: false, get: async () => ({ type: size.type, data: base64(bytes) }) };
  }
  let bitmap: ImageBitmap;
  try {
    // a photo from a phone is turned the way the browser will show it, so that places fit
    bitmap = await createImageBitmap(new Blob([data], { type: size.type }), { imageOrientation: 'from-image' });
  } catch {
    throw new ImportError('broken', 'This picture cannot be opened. The file may be damaged.');
  }
  return fromSource(bitmap, bitmap.width, bitmap.height);
}

/** A picture that is already drawn, such as a rendered page of a scan. */
export function fromSource(source: CanvasImageSource, w: number, h: number): Picture {
  return {
    w,
    h,
    cuts: true,
    async get(cut) {
      const canvas = document.createElement('canvas');
      canvas.width = cut.sent.w;
      canvas.height = cut.sent.h;
      const g = canvas.getContext('2d');
      if (!g) throw new ImportError('canvas', 'This browser cannot draw the picture.');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(source, cut.x, cut.y, cut.w, cut.h, 0, 0, cut.sent.w, cut.sent.h);
      const blob = (type: MediaType, q?: number) =>
        new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new ImportError('canvas', 'This browser cannot save the picture.'))), type, q));
      let b = await blob('image/png');
      let type: MediaType = 'image/png';
      for (const q of [0.92, 0.8, 0.6]) {
        if (b.size <= BYTES) break;
        type = 'image/jpeg';
        b = await blob(type, q);
      }
      canvas.width = canvas.height = 0;
      return { type, data: base64(new Uint8Array(await b.arrayBuffer())) };
    },
  };
}
