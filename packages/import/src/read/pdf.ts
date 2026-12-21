/**
 * Reads the lines, curves and text of a PDF page with pdf.js. Nothing is rendered here, so it
 * runs the same in a browser and in Node.
 *
 * pdf.js gets the bytes and no address, so it has nothing to fetch. Scripts in a PDF are not
 * run: `isEvalSupported` is off, and form scripting lives in a pdf.js module that is not loaded.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { Budget, ImportError, LIMITS } from '../limits';
import { decode } from './cad-text';
import { Bins, boxOf, emptyDrawing, grow, Sink, within, type Box, type Drawing, type Ink, type P, type Step, type Text } from '../drawing';

type PdfJs = typeof import('pdfjs-dist');
let loading: Promise<PdfJs> | null = null;

const inNode = () => typeof process !== 'undefined' && !!process.versions?.node && typeof (globalThis as { document?: unknown }).document === 'undefined';

/**
 * The legacy build everywhere: it is the one build that runs in both places, so the tests run
 * the code that the browser runs. Node loads the worker module by itself; a bundler turns the
 * `new URL` below into a file of its own.
 */
export function pdfjs(): Promise<PdfJs> {
  loading ??= (async () => {
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as PdfJs;
    if (!inNode() && !lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
    return lib;
  })();
  return loading;
}

/**
 * pdf.js asks `window` for the address of its worker. Our own worker has no window, and pdf.js
 * would then unpack the file on the same thread, where no clock can stop it. So it gets a worker
 * that was started here. Null: let pdf.js find its own way.
 */
async function innerWorker(lib: PdfJs, budget: Budget): Promise<Worker | null> {
  if (inNode() || typeof document !== 'undefined' || typeof Worker !== 'function') return null;
  let inner: Worker;
  try {
    inner = new Worker(lib.GlobalWorkerOptions.workerSrc, { type: 'module' });
  } catch {
    return null;
  }
  // it says `ready` once it has loaded
  const up = await budget.until(
    new Promise<boolean>((ok) => {
      inner.addEventListener('message', () => ok(true), { once: true });
      inner.addEventListener('error', () => ok(false), { once: true });
    }),
    () => inner.terminate(),
  );
  if (up) return inner;
  inner.terminate();
  return null;
}

export async function openPdf(data: ArrayBuffer, budget: Budget): Promise<PDFDocumentProxy> {
  const lib = await pdfjs();
  const inner = await innerWorker(lib, budget);
  // pdf.js takes the buffer over, so it gets a copy
  const task = lib.getDocument({
    data: new Uint8Array(data.slice(0)),
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    stopAtErrors: false,
    verbosity: 0,
    maxImageSize: 3 * LIMITS.pixels,
    // in a worker there is no page that could hold a font
    ...(typeof document === 'undefined' ? { disableFontFace: true, useSystemFonts: false } : {}),
    canvasMaxAreaInBytes: 256 * 1024 * 1024,
    ...(inner ? { worker: lib.PDFWorker.create({ port: inner } as unknown as Parameters<typeof lib.PDFWorker.create>[0]) } : {}),
  });
  if (inner) {
    // pdf.js leaves a worker alone that it did not start
    const destroy = task.destroy.bind(task);
    task.destroy = async () => {
      const gone = destroy().catch(() => {});
      inner.terminate();
      await Promise.race([gone, new Promise((ok) => setTimeout(ok, 200))]);
    };
  }
  try {
    return await budget.until(task.promise, () => void task.destroy());
  } catch (e) {
    if (e instanceof ImportError) throw e;
    budget.now();
    const name = e instanceof Error ? e.name : '';
    if (name === 'PasswordException') throw new ImportError('password', 'This PDF is protected with a password. Save a copy without one and try again.');
    throw new ImportError('broken', 'This PDF cannot be opened. The file may be damaged or cut short.');
  }
}

type M = [number, number, number, number, number, number];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const apply = (m: M, x: number, y: number): P => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

interface State {
  m: M;
  w: number;
  dash: boolean;
  stroke: number;
  fill: number;
}

const hex = (v: unknown, old: number): number => {
  if (typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v)) return parseInt(v.slice(1, 7), 16);
  return old;
};

interface Commands {
  length: number;
  fnArray: number[];
}

/**
 * The drawing commands of a page. pdf.js collects them all before it hands them over, and 100 KB
 * can unpack to millions, so they are counted while they come in. The hook is the method that
 * takes each batch. Without it, in some later version, the time limit still holds.
 */
async function commandsOf(doc: PDFDocumentProxy, page: PDFPageProxy, path: number, budget: Budget) {
  const stop = () => void doc.loadingTask.destroy();
  const inner = page as unknown as { _renderPageChunk?: (batch: Commands, state: unknown) => void };
  const take = inner._renderPageChunk;
  let fail: (e: unknown) => void = () => {};
  const over = new Promise<never>((_, no) => (fail = no));
  // the race below may be over before this one is lost
  over.catch(() => {});
  let all = 0;
  let paths = 0;
  if (typeof take === 'function')
    inner._renderPageChunk = (batch, state) => {
      all += batch.length;
      for (let i = 0; i < batch.length; i++) if (batch.fnArray[i] === path) paths++;
      try {
        budget.now();
        if (all > LIMITS.commands) throw tooMany(LIMITS.commands, 'drawing commands');
        if (paths > LIMITS.paths) throw tooMany(LIMITS.paths, 'lines');
      } catch (e) {
        stop();
        return fail(e);
      }
      take.call(page, batch, state);
    };
  return await budget.until(Promise.race([page.getOperatorList(), over]), stop);
}
const tooMany = (limit: number, what: string) =>
  new ImportError(
    'too-large',
    `This page has too many lines to read here. The limit is ${limit.toLocaleString('en-US')} ${what}. Turn off hatches and backgrounds in the CAD program and plot the one-line again.`,
  );

async function textOf(page: PDFPageProxy, budget: Budget): Promise<TextItem[]> {
  const out: TextItem[] = [];
  const reader = (page.streamTextContent() as ReadableStream<{ items: (TextItem | object)[] }>).getReader();
  for (;;) {
    const { value, done } = await budget.until(reader.read(), () => void reader.cancel(new Error('stopped')).catch(() => {}));
    if (done) return out;
    for (const it of value.items) if ('str' in it && it.str.trim()) out.push(it);
    if (out.length >= LIMITS.texts) {
      void reader.cancel(new Error('enough')).catch(() => {});
      return out;
    }
  }
}

/** Text of a page: real text, and the notes AutoCAD leaves where it drew letters as lines. */
export async function readTexts(page: PDFPageProxy, budget: Budget): Promise<{ texts: Text[]; drawn: Text[] }> {
  const view = page.getViewport({ scale: 1 });
  const vm = view.transform as M;
  const texts: Text[] = [];
  for (const it of await textOf(page, budget)) {
    budget.check();
    const m = mul(vm, it.transform as M);
    const size = Math.hypot(m[2], m[3]);
    if (!(size > 0.5)) continue;
    const len = it.width * scaleOf(vm);
    const ang = Math.atan2(m[1], m[0]);
    const [ux, uy] = [Math.cos(ang), Math.sin(ang)];
    // the way up from the baseline, which also covers mirrored text
    const [vx, vy] = [m[2] / size, m[3] / size];
    const h = size * 0.72;
    const o: P = [m[4], m[5]];
    const box = boxOf([o, [o[0] + ux * len, o[1] + uy * len], [o[0] + vx * h, o[1] + vy * h], [o[0] + ux * len + vx * h, o[1] + uy * len + vy * h]]);
    if (box[2] < 0 || box[3] < 0 || box[0] > view.width || box[1] > view.height) continue;
    texts.push({ s: decode(it.str), rot: (Math.round((-ang * 180) / Math.PI) + 360) % 360, h, box });
  }
  const drawn: Text[] = [];
  for (const a of (await budget.until(page.getAnnotations({ intent: 'display' }), () => {})) as {
    titleObj?: { str?: string };
    contentsObj?: { str?: string };
    rect?: number[];
  }[]) {
    if (a.titleObj?.str !== 'AutoCAD SHX Text' || !a.contentsObj?.str?.trim() || !a.rect || drawn.length >= LIMITS.texts) continue;
    const box = boxOf([apply(vm, a.rect[0]!, a.rect[1]!), apply(vm, a.rect[2]!, a.rect[3]!)]);
    const s = decode(a.contentsObj.str);
    const w = box[2] - box[0],
      h = box[3] - box[1];
    const up = h > 1.4 * w && s.length > 2;
    // the note's frame stands a little off the letters
    drawn.push({ s, rot: up ? 90 : 0, h: Math.min(w, h) * 0.74, box });
  }
  return { texts, drawn };
}

export async function readPage(doc: PDFDocumentProxy, n: number, budget: Budget): Promise<Drawing> {
  const lib = await pdfjs();
  const O = lib.OPS;
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const d = emptyDrawing(view.width, view.height);
  const sink = new Sink(d);
  const ops = await commandsOf(doc, page, O.constructPath, budget);
  const layers = await doc.getOptionalContentConfig();

  let s: State = { m: view.transform as M, w: 1, dash: false, stroke: 0, fill: 0 };
  const stack: State[] = [];
  const marks: boolean[] = [];
  let hidden = 0;
  let images = 0;
  const image = (m: M) => {
    images += Math.min(d.w * d.h, Math.abs(m[0] * m[3] - m[1] * m[2]));
  };
  const setDash = (a: unknown) => {
    // a dash that is longer than any gap a person can see is drawn as a full line
    s.dash = Array.isArray(a) && a.length > 0 && a.some((x) => typeof x === 'number' && x > 0);
  };

  for (let i = 0; i < ops.fnArray.length; i++) {
    budget.check();
    if ((i & 4095) === 0) await budget.pause();
    const fn = ops.fnArray[i]!;
    const args = ops.argsArray[i] as unknown[];
    switch (fn) {
      case O.save:
        stack.push({ ...s });
        break;
      case O.restore:
      case O.paintFormXObjectEnd:
        s = stack.pop() ?? s;
        break;
      case O.paintFormXObjectBegin:
        stack.push({ ...s });
        if (args[0]) s.m = mul(s.m, Array.from(args[0] as ArrayLike<number>) as M);
        break;
      case O.transform:
        s.m = mul(s.m, args as M);
        break;
      case O.setLineWidth:
        s.w = args[0] as number;
        break;
      case O.setDash:
        setDash(args[0]);
        break;
      case O.setGState:
        for (const [k, v] of args[0] as [string, unknown][]) {
          if (k === 'LW') s.w = v as number;
          if (k === 'D') setDash((v as unknown[])[0]);
        }
        break;
      case O.setStrokeRGBColor:
      case O.setStrokeColor:
      case O.setStrokeColorN:
      case O.setStrokeGray:
      case O.setStrokeCMYKColor:
        s.stroke = hex(args[0], s.stroke);
        break;
      case O.setFillRGBColor:
      case O.setFillColor:
      case O.setFillColorN:
      case O.setFillGray:
      case O.setFillCMYKColor:
        s.fill = hex(args[0], s.fill);
        break;
      case O.beginMarkedContent:
        marks.push(true);
        break;
      case O.beginMarkedContentProps: {
        const shown = args[0] !== 'OC' || layers.isVisible(args[1] as never);
        marks.push(shown);
        if (!shown) hidden++;
        break;
      }
      case O.endMarkedContent:
        if (marks.pop() === false) hidden--;
        break;
      case O.paintImageXObject:
      case O.paintInlineImageXObject:
      case O.paintImageMaskXObject:
        if (!hidden) image(s.m);
        break;
      case O.paintImageMaskXObjectGroup:
      case O.paintInlineImageXObjectGroup:
      case O.paintImageXObjectRepeat:
      case O.paintImageMaskXObjectRepeat:
        if (!hidden) images += 0.01 * d.w * d.h;
        break;
      case O.constructPath: {
        if (hidden) break;
        const op = args[0] as number;
        const data = (args[1] as (Float32Array | null)[])[0];
        if (!data || op === O.endPath) break;
        const ink: Ink = {
          stroke: op === O.stroke || op === O.closeStroke || op === O.fillStroke || op === O.eoFillStroke || op === O.closeFillStroke || op === O.closeEOFillStroke,
          fill: op === O.fill || op === O.eoFill || op === O.fillStroke || op === O.eoFillStroke || op === O.closeFillStroke || op === O.closeEOFillStroke,
          fillColor: s.fill,
          color: s.stroke,
          w: s.w * scaleOf(s.m),
          dash: s.dash,
        };
        if (!ink.stroke && !ink.fill) break;
        drawPath(sink, data, s.m, ink, d);
        if (sink.count > LIMITS.pieces) throw tooMany(LIMITS.pieces, 'lines');
        break;
      }
    }
  }
  const { texts, drawn } = await readTexts(page, budget);
  d.imageShare = Math.min(1, images / (d.w * d.h));
  d.texts = [...texts, ...drawn];
  if (drawn.length) eraseLetters(d, drawn);
  eraseInk(d);
  page.cleanup();
  return d;
}

function drawPath(sink: Sink, data: Float32Array, m: M, ink: Ink, page: Drawing): void {
  let start: P | null = null;
  let steps: Step[] = [];
  const flush = (closed: boolean) => {
    if (start) {
      const b = boxOf([start, ...steps.map((s) => s.to)]);
      if (b[2] >= -5 && b[3] >= -5 && b[0] <= page.w + 5 && b[1] <= page.h + 5) sink.path(start, steps, closed, ink);
    }
    steps = [];
  };
  let at: P = [0, 0];
  for (let i = 0; i < data.length; ) {
    switch (data[i++]) {
      case 0:
        flush(false);
        at = start = apply(m, data[i]!, data[i + 1]!);
        i += 2;
        break;
      case 1:
        at = apply(m, data[i]!, data[i + 1]!);
        steps.push({ to: at });
        i += 2;
        break;
      case 2:
        at = apply(m, data[i + 4]!, data[i + 5]!);
        steps.push({ c1: apply(m, data[i]!, data[i + 1]!), c2: apply(m, data[i + 2]!, data[i + 3]!), to: at });
        i += 6;
        break;
      case 3: {
        const q = apply(m, data[i]!, data[i + 1]!);
        const to = apply(m, data[i + 2]!, data[i + 3]!);
        steps.push({ c1: [at[0] + (2 / 3) * (q[0] - at[0]), at[1] + (2 / 3) * (q[1] - at[1])], c2: [to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1])], to });
        at = to;
        i += 4;
        break;
      }
      case 4:
        flush(true);
        break;
      default:
        i = data.length;
    }
  }
  flush(false);
}

/** Some programs fill the shapes of letters and add the words invisibly. The shapes are not symbols. */
function eraseInk(d: Drawing): void {
  if (!d.fills.length && !d.segs.some((s) => s.solid)) return;
  const bins = new Bins<Text>(40);
  // the box of a tilted stamp covers half the sheet, and says nothing about where its letters are
  for (const t of d.texts) if (Math.abs(t.rot - 90 * Math.round(t.rot / 90)) < 8) bins.add(t.box, t);
  const covered = (b: Box) => bins.near(b).some((t) => Math.max(b[2] - b[0], b[3] - b[1]) < 1.6 * t.h && within(b, grow(t.box, 0.35 * t.h)));
  d.fills = d.fills.filter((f) => !covered(f.box));
  d.segs = d.segs.filter((s) => !s.solid || !covered(boxOf([s.a, s.b])));
  d.circles = d.circles.filter((c) => !c.filled || !covered([c.c[0] - c.r, c.c[1] - c.r, c.c[0] + c.r, c.c[1] + c.r]));
}

/** Letters that were drawn as lines are known from the notes; take their strokes off the page. */
export function eraseLetters(d: Drawing, notes: readonly Text[]): void {
  const cells = new Map<string, Text[]>();
  const size = 40;
  for (const t of notes)
    for (let x = Math.floor(t.box[0] / size); x <= Math.floor(t.box[2] / size); x++)
      for (let y = Math.floor(t.box[1] / size); y <= Math.floor(t.box[3] / size); y++) {
        const k = `${x},${y}`;
        const l = cells.get(k);
        if (l) l.push(t);
        else cells.set(k, [t]);
      }
  const covered = (pts: P[], len: number) =>
    (cells.get(`${Math.floor(pts[0]![0] / size)},${Math.floor(pts[0]![1] / size)}`) ?? []).some(
      (t) => len < 2.2 * t.h && pts.every((p) => p[0] >= t.box[0] - 0.5 && p[0] <= t.box[2] + 0.5 && p[1] >= t.box[1] - 0.5 && p[1] <= t.box[3] + 0.5),
    );
  d.segs = d.segs.filter((s) => !covered([s.a, s.b], Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1])));
  d.arcs = d.arcs.filter((a) => !covered([a.p0, a.mid, a.p1], 2 * a.r));
  d.circles = d.circles.filter(
    (c) =>
      !covered(
        [
          [c.c[0] - c.r, c.c[1]],
          [c.c[0] + c.r, c.c[1]],
        ],
        2 * c.r,
      ),
  );
}
