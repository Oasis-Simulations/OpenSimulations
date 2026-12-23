/**
 * Small files that ask for far more work than they look like. Each one must end soon, with a
 * message that a person can act on, and never take the page with it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importFile, type ImportOptions } from '../src/index';
import { cells } from '../src/csv';
import { Budget, LIMITS } from '../src/limits';
import { cadText } from '../src/read/cad-text';
import { dxf, line, packed, pdfOps, rawPdf, service, toDxf, type Op } from './draw';
import { SLOW } from '../../../tools/testing/pace';

const text = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const run = (name: string, data: ArrayBuffer, o: ImportOptions = {}) => importFile({ name, data }, o);
const timed = async (work: () => unknown): Promise<number> => {
  const t = performance.now();
  await work();
  return performance.now() - t;
};

describe('DXF', () => {
  it.each([
    ['stacked text that never ends', '\\S'.repeat(100_000)],
    ['open braces', '{'.repeat(200_000)],
    ['formats without an end', '\\A1'.repeat(70_000)],
    ['font names without an end', '{\\fArial|b0'.repeat(20_000)],
    ['percent signs', '%%'.repeat(100_000)],
    ['spaces', ' '.repeat(200_000)],
  ])('reads %s in one pass', async (_, s) => {
    expect(await timed(() => cadText(s, true))).toBeLessThan(200);
  });
  it('still reads what the formats mean', () => {
    expect(cadText('{\\fArial|b1;T-1}\\P\\H2.5x;1500 KVA\\P\\S1/2;', true)).toEqual(['T-1', '1500 KVA', '1/2']);
  });
  it('stops at a grid of a block that repeats a million times', async () => {
    const block = dxf([0, 'BLOCK'], [2, 'B'], [10, 0], [20, 0], [0, 'LINE'], [10, 0], [20, 0], [11, 1], [21, 1], [0, 'ENDBLK']);
    const grid = dxf([0, 'INSERT'], [2, 'B'], [10, 0], [20, 0], [70, 30_000], [71, 30_000], [44, 1], [45, 1]);
    const ms = await timed(() => expect(run('a.dxf', toDxf([], block, grid))).rejects.toMatchObject({ name: 'ImportError' }));
    expect(ms).toBeLessThan(5000 * SLOW);
  });
});

describe('PDF', () => {
  it('stops at a page that unpacks to more commands than any drawing has', async () => {
    const file = rawPdf([packed('0 0 m 9 9 l S\n'.repeat(900_000))]);
    expect(file.byteLength).toBeLessThan(100_000);
    const ms = await timed(() =>
      expect(run('a.pdf', file)).rejects.toMatchObject({ code: 'too-large', message: expect.stringMatching(/too many lines.* The limit is [\d,]+ /) as string }),
    );
    expect(ms).toBeLessThan(30_000 * SLOW);
  });
  it('gives up when the time is over, also while pdf.js works', async () => {
    const budget = new Budget(undefined, undefined, 50);
    let stopped = 0;
    await expect(budget.until(new Promise(() => {}), () => stopped++)).rejects.toMatchObject({ code: 'time', message: expect.stringContaining('seconds') as string });
    expect(stopped).toBe(1);
  });
});

describe('CSV', () => {
  const read = (s: string) => () => cells(s, new Budget());
  it('names the limit it stops at', () => {
    expect(read('a,'.repeat(5000))).toThrow(String(LIMITS.columns));
    expect(read('x'.repeat(LIMITS.cell + 2))).toThrow(String(LIMITS.cell));
    expect(read(`tag,type\n"${'x\n'.repeat(4000)}`)).toThrow(/quote that opens in row 2/);
  });
  it('gets through a million empty lines', async () => {
    expect(await timed(read('\n'.repeat(1_000_000)))).toBeLessThan(1500);
  });
});

describe('JSON', () => {
  it('counts before it checks each entry', async () => {
    const nodes = Array.from({ length: 20_000 }, (_, i) => ({ id: `n${i}`, type: 'load' }));
    const ms = await timed(() =>
      expect(run('a.json', text(JSON.stringify({ schema: 'openline3d/1', id: 'x', name: 'x', nodes, edges: [] })))).rejects.toMatchObject({ code: 'too-large' }),
    );
    expect(ms).toBeLessThan(1500 * SLOW);
  });
  it('answers a hundred thousand open brackets', async () => {
    await expect(run('a.json', text('['.repeat(100_000)))).rejects.toMatchObject({ name: 'ImportError' });
  });
});

describe('lines on one spot', () => {
  it('do not multiply', async () => {
    const same: Op[] = Array.from({ length: 30_000 }, (_, i) => line([300, 300], [300 + (i % 7), 340]));
    const ms = await timed(() => run('a.pdf', rawPdf([packed(pdfOps([...service(), ...same]))])).catch((e: unknown) => expect(e).toMatchObject({ name: 'ImportError' })));
    expect(ms).toBeLessThan(40_000 * SLOW);
  });
});

/** The page side of the reader, with a worker that only does what the test tells it. */
describe('the reader in a worker', () => {
  class Fake {
    static last: Fake;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { preventDefault(): void }) => void) | null = null;
    ended = 0;
    sent: unknown[] = [];
    constructor() {
      Fake.last = this;
    }
    postMessage(m: unknown) {
      this.sent.push(m);
    }
    terminate() {
      this.ended++;
    }
    say(data: unknown) {
      this.onmessage?.({ data });
    }
  }
  const start = (o: ImportOptions = {}) => {
    vi.stubGlobal('Worker', Fake);
    vi.stubGlobal('document', {});
    const result = run('a.csv', text('tag,type\nU,utility\n'), o);
    result.catch(() => {});
    return result;
  };
  const up = () => vi.waitFor(() => expect(Fake.last?.onmessage).toBeTruthy());
  afterEach(() => {
    vi.unstubAllGlobals();
    (Fake as { last?: Fake }).last = undefined;
  });

  it('is not disturbed by what pdf.js says to the page', async () => {
    const r = start();
    await up();
    Fake.last.say({ sourceName: 'worker', targetName: 'main', action: 'ready', data: null });
    Fake.last.say({ kind: 'ready' });
    expect(Fake.last.sent).toHaveLength(1);
    Fake.last.say({ sourceName: 'worker', targetName: 'main', action: 'test' });
    expect(Fake.last.ended).toBe(0);
    Fake.last.say({ kind: 'error', code: 'nothing-found', text: 'Nothing.' });
    await expect(r).rejects.toMatchObject({ code: 'nothing-found' });
    expect(Fake.last.ended).toBe(1);
  });
  it('ends the worker when the person cancels', async () => {
    const stop = new AbortController();
    const r = start({ signal: stop.signal });
    await up();
    Fake.last.say({ kind: 'ready' });
    const worker = Fake.last;
    stop.abort();
    await expect(r).rejects.toMatchObject({ code: 'aborted' });
    expect(worker.ended).toBe(1);
  });
  it('does not try a file on the page that brought the worker down', async () => {
    const r = start();
    await up();
    Fake.last.say({ kind: 'ready' });
    Fake.last.onerror!({ preventDefault() {} });
    await expect(r).rejects.toMatchObject({ code: 'broken' });
  });
  it('reads on the page when the worker never starts', async () => {
    const r = start();
    await up();
    Fake.last.onerror!({ preventDefault() {} });
    expect((await r).doc.nodes[0]).toMatchObject({ id: 'U', type: 'utility' });
  });
});
