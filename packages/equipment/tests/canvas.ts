/** Every text that was painted on the canvas below. */
export const painted: string[] = [];

/** A canvas that takes every call, so that label textures can be made without a browser. */
export function fakeCanvas() {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k === 'fillText' ? (text: string) => painted.push(text) : undefined) ?? t[k] ?? (() => ({ width: 10, addColorStop() {} })),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  class ImageData {
    data: Uint8ClampedArray;
    constructor(
      public width: number,
      public height: number,
    ) {
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  }
  Object.assign(globalThis, {
    ImageData,
    document: { createElement: () => ({ width: 0, height: 0, getContext: () => context }), createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) },
  });
}

/** A text that a drawing prints, with the room that it takes, in the pixels of the drawing. */
export interface Word {
  text: string;
  x0: number;
  x1: number;
  y: number;
  px: number;
}
/** Every text that `draw` prints. `wide` says how wide a text of this size is. */
export function wordsOf(draw: (g: CanvasRenderingContext2D) => void, wide: (text: string, px: number) => number): Word[] {
  const out: Word[] = [];
  const own: Record<string, unknown> = { font: '10px Arial', textAlign: 'left' };
  const px = () => Number(/([\d.]+)px/.exec(String(own.font))![1]);
  own.measureText = (text: string) => ({ width: wide(text, px()) });
  own.fillText = (text: string, x: number, y: number) => {
    const w = wide(text, px());
    const x0 = own.textAlign === 'right' ? x - w : own.textAlign === 'center' ? x - w / 2 : x;
    out.push({ text, x0, x1: x0 + w, y, px: px() });
  };
  draw(new Proxy(own, { get: (t, k: string) => t[k] ?? (() => {}), set: (t, k: string, v) => ((t[k] = v), true) }) as unknown as CanvasRenderingContext2D);
  return out;
}
