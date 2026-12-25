import { MAX_EDGES, MAX_NODES } from '@openline3d/core';

/** What a file may cost. A drawing set from a stranger must not be able to freeze the page. */
export const LIMITS = {
  /** bytes of a file */
  file: 80 * 1024 * 1024,
  /** pages that are looked at when no page is named */
  pages: 150,
  /** straight or curved pieces on one page */
  pieces: 400_000,
  /** text items on one page */
  texts: 60_000,
  /** entities in a DXF after its blocks are taken apart */
  entities: 400_000,
  /** how deep a DXF block may hold other blocks */
  depth: 12,
  /** rows in a schedule */
  rows: 5000,
  /** columns of a schedule, and characters in one cell */
  columns: 500,
  cell: 20_000,
  /** characters of one text */
  text: 400,
  /** characters of one CAD text with its formatting still in it */
  cadText: 20_000,
  /** drawing commands on one page of a PDF, and how many of them may be paths */
  commands: 1_500_000,
  paths: 600_000,
  /** group codes in a DXF */
  groups: 12_000_000,
  /** symbols, meters and terminals together, before anything is left out */
  symbols: 12_000,
  /** comparisons of one kind between neighbours on a page. Lines that all lie on one spot would need billions. */
  compares: 400_000_000,
  /** pixels of a picture */
  pixels: 120_000_000,
  /** nodes and connections in the result */
  nodes: MAX_NODES,
  edges: MAX_EDGES,
  /** connections that a reader finds, before the ones that it found twice are put together */
  links: 10_000,
  /** nodes, connections and other entries in a document of this program */
  jsonNodes: 10_000,
  jsonEdges: 40_000,
  /** milliseconds for one file */
  time: 90_000,
  /** milliseconds for a picture, which a model reads over the network */
  pictureTime: 900_000,
} as const;

/** An import that stopped for a reason the user can act on. The message is shown as it is. */
export class ImportError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}

/**
 * Time budget and abort in one object. `check` is cheap enough for inner loops. `pause` gives
 * the page a turn, so that a click on Cancel can arrive.
 */
export class Budget {
  private n = 0;
  private last: number;
  private readonly end: number;
  private readonly ms: number;
  readonly signal: AbortSignal | undefined;
  readonly report: (done: number, text: string) => void;
  constructor(signal?: AbortSignal, report?: (done: number, text: string) => void, ms: number = LIMITS.time) {
    this.signal = signal;
    this.report = report ?? (() => {});
    this.last = performance.now();
    this.end = this.last + ms;
    this.ms = ms;
  }
  private late(): ImportError {
    return new ImportError('time', `This file takes longer than ${Math.round(this.ms / 1000)} seconds to read. Save only the one-line page as its own file and try again.`);
  }
  now(): void {
    if (this.signal?.aborted) throw new ImportError('aborted', 'The import was cancelled.');
    if (performance.now() > this.end) throw this.late();
  }
  /** milliseconds that are left */
  get left(): number {
    return this.end - performance.now();
  }
  /**
   * Waits for work that cannot look at the clock itself. When the time is up or the person
   * cancels, `stop` ends the work and the wait is over, whether the work listens or not.
   */
  until<T>(work: Promise<T>, stop: () => void): Promise<T> {
    this.now();
    return new Promise<T>((ok, no) => {
      const end = () => {
        clearTimeout(timer);
        this.signal?.removeEventListener('abort', cut);
      };
      const cut = () => {
        end();
        stop();
        no(this.signal?.aborted ? new ImportError('aborted', 'The import was cancelled.') : this.late());
      };
      const timer = setTimeout(cut, Math.max(0, this.left));
      this.signal?.addEventListener('abort', cut, { once: true });
      work.then(
        (v) => {
          end();
          ok(v);
        },
        (e: unknown) => {
          end();
          no(e);
        },
      );
    });
  }
  check(): void {
    if ((++this.n & 1023) === 0) this.now();
  }
  async pause(): Promise<void> {
    this.now();
    if (performance.now() - this.last > 40) {
      await new Promise((r) => setTimeout(r, 0));
      this.last = performance.now();
      this.now();
    }
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

/**
 * Text from a file, made plain: no control or direction characters, no angle brackets, one line,
 * bounded. Panes render text as text, and this keeps a tag harmless in places that do not.
 */
export function plain(s: string, max: number = LIMITS.text): string {
  return s.replace(CONTROL, ' ').replace(/</g, '‹').replace(/>/g, '›').replace(/\s+/g, ' ').trim().slice(0, max);
}
