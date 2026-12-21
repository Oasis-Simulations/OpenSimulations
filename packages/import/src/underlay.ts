/**
 * The page behind the result, for the editor. Only a browser can draw it; the reader itself does
 * not need it. The address is an object URL: call `URL.revokeObjectURL` when the picture is no
 * longer shown.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Drawing } from './drawing';
import { Budget, ImportError } from './limits';
import { openPdf } from './read/pdf';

export const canDraw = () => typeof document !== 'undefined' && typeof createImageBitmap === 'function';

/** `w` and `h` are in the units of `pos` on the items, not in pixels */
export interface Underlay {
  url: string;
  w: number;
  h: number;
}

export async function drawPage(doc: PDFDocumentProxy, n: number, long: number, budget: Budget): Promise<{ canvas: HTMLCanvasElement; w: number; h: number }> {
  if (!canDraw()) throw new ImportError('canvas', 'A page can only be shown in a browser.');
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: long / Math.max(view.width, view.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const task = page.render({ canvas, viewport, background: '#fff' });
  await budget.until(task.promise, () => {
    // the promise of a cancelled task fails, and nobody waits for it any more
    task.promise.catch(() => {});
    task.cancel();
  });
  page.cleanup();
  return { canvas, w: view.width, h: view.height };
}

export async function pageUnderlay(doc: PDFDocumentProxy, n: number, long: number, budget: Budget): Promise<Underlay> {
  const { canvas, w, h } = await drawPage(doc, n, long, budget);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!blob) throw new ImportError('canvas', 'This browser cannot save the picture of the page.');
  return { url: URL.createObjectURL(blob), w, h };
}

/** One page of a PDF as a picture. In a browser only. */
export async function underlay(data: ArrayBuffer, page = 1, long = 3000, budget = new Budget()): Promise<Underlay> {
  const doc = await openPdf(data, budget);
  try {
    return await pageUnderlay(doc, page, long, budget);
  } finally {
    await doc.loadingTask.destroy();
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const f = (x: number) => String(Math.round(x * 100) / 100);

/** A CAD drawing as an SVG picture. It is shown through an `img`, where nothing in it can run. */
export function drawingSvg(all: Drawing): string {
  const more = all.shown;
  const d = more
    ? {
        ...all,
        segs: [...all.segs, ...more.segs],
        arcs: [...all.arcs, ...more.arcs],
        circles: [...all.circles, ...more.circles],
        fills: [...all.fills, ...more.fills],
        texts: [...all.texts, ...more.texts],
      }
    : all;
  const thin = Math.max(d.w, d.h) / 3000;
  const paths = d.segs.map((s) => `M${f(s.a[0])} ${f(s.a[1])}L${f(s.b[0])} ${f(s.b[1])}`);
  for (const a of d.arcs)
    paths.push(`M${f(a.p0[0])} ${f(a.p0[1])}Q${f(2 * a.mid[0] - (a.p0[0] + a.p1[0]) / 2)} ${f(2 * a.mid[1] - (a.p0[1] + a.p1[1]) / 2)} ${f(a.p1[0])} ${f(a.p1[1])}`);
  const circles = d.circles.map((c) => `<circle cx="${f(c.c[0])}" cy="${f(c.c[1])}" r="${f(c.r)}"${c.filled ? ' fill="#222"' : ''}/>`);
  const texts = d.texts.map((t) => {
    const [x0, y0, x1, y1] = t.box;
    // the foot of the first letter, for the four ways a text can run
    const [x, y] = t.set ? t.set.at : t.rot === 90 ? [x1, y1] : t.rot === 180 ? [x1, y0] : t.rot === 270 ? [x0, y0] : [x0, y1];
    const len = t.set ? t.set.run : t.rot === 90 || t.rot === 270 ? y1 - y0 : x1 - x0;
    return `<text x="${f(x)}" y="${f(y)}" font-size="${f(t.set?.size ?? t.h / 0.72)}"${(t.set || t.rot % 90 === 0) && t.s.length > 1 ? ` textLength="${f(len)}" lengthAdjust="spacingAndGlyphs"` : ''}${t.rot ? ` transform="rotate(${-t.rot} ${f(x)} ${f(y)})"` : ''}>${esc(t.s)}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(d.w)}" height="${f(d.h)}" viewBox="0 0 ${f(d.w)} ${f(d.h)}"><rect width="100%" height="100%" fill="#fff"/><g fill="none" stroke="#222" stroke-width="${f(Math.max(thin, 0.01))}"><path d="${paths.join('')}"/>${circles.join('')}</g><g fill="#222" font-family="Arial, Helvetica, sans-serif">${texts.join('')}</g></svg>`;
}
