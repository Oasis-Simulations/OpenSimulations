/**
 * Things that are made once per key, shared, and large: the merged parts of a unit, a printed face.
 *
 * What is on show stays. Of the rest only the last ones stay, so that a page that opens one
 * document after another does not grow without end. `hold` tells that something is on show.
 *
 * Something that is drawn without a `hold` can be let go of too. That does not harm the picture:
 * `dispose` in three frees the copy on the graphics card, and the next frame that draws the thing
 * makes the copy again.
 */
interface Entry<T> {
  key: string;
  item: T;
  holds: number;
}

export class Shelf<T> {
  /** the one that was used last is at the end */
  private readonly entries = new Map<string, Entry<T>>();
  private readonly owners = new WeakMap<object, Entry<T>>();
  private due = false;

  /**
   * `spare`: how many stay that are not on show. `pieces`: the objects of an item that `hold` takes.
   * `free`: gives back what the item has on the graphics card.
   */
  constructor(
    private readonly spare: number,
    private readonly pieces: (item: T) => readonly object[],
    private readonly free: (item: T) => void,
  ) {}

  /** What is kept under the key, made on the first call. */
  get(key: string, make: () => T): T {
    const hit = this.entries.get(key);
    const e = hit ?? { key, item: make(), holds: 0 };
    this.last(e);
    if (!hit) {
      for (const piece of this.pieces(e.item)) this.owners.set(piece, e);
      this.tidy();
    }
    return e.item;
  }
  /** Was this made here? */
  made(piece: object): boolean {
    return this.owners.has(piece);
  }
  /** Is there an item here for which this is true? */
  some(test: (item: T) => boolean): boolean {
    for (const e of this.entries.values()) if (test(e.item)) return true;
    return false;
  }
  /** The item with this piece is on show until the returned function is called. A piece from elsewhere is ignored. */
  hold(piece: object): () => void {
    const e = this.owners.get(piece);
    if (!e) return () => {};
    e.holds++;
    // it was let go of between the render and now
    if (!this.entries.has(e.key)) this.last(e);
    let over = false;
    return () => {
      if (over) return;
      over = true;
      if (--e.holds) return;
      if (this.entries.get(e.key) !== e) {
        // another copy has its place by now
        this.free(e.item);
        return;
      }
      this.last(e);
      // React takes everything down before it puts up the next: look when both are done
      if (this.due) return;
      this.due = true;
      queueMicrotask(() => {
        this.due = false;
        this.tidy();
      });
    };
  }

  private last(e: Entry<T>): void {
    this.entries.delete(e.key);
    this.entries.set(e.key, e);
  }
  private tidy(): void {
    let idle = 0;
    for (const e of this.entries.values()) if (!e.holds) idle++;
    for (const e of this.entries.values()) {
      if (idle <= this.spare) return;
      if (e.holds) continue;
      this.entries.delete(e.key);
      this.free(e.item);
      idle--;
    }
  }
}
