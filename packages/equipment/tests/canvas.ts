/** Every text that was painted on the canvas below. */
export const painted: string[] = [];

/** A canvas that takes every call, so that label textures can be made without a browser. */
export function fakeCanvas() {
  const context = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) =>
      (k === 'fillText' ? (text: string) => painted.push(text) : undefined) ?? t[k] ?? (() => ({ width: 10, addColorStop() {}, data: new Uint8ClampedArray(4 * 512 * 512) })),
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
