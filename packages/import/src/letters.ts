/** How wide a text is. No reader and no writer here has a page to measure it on. */

/** Advance widths of ASCII 32 to 126 in Helvetica, Arial and their bold, in thousandths of the type size. */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667,
  722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556,
  278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722,
  722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556,
  333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

export const lettersWidth = (s: string, size: number, bold = false): number =>
  ([...s].reduce((w, c) => w + ((bold ? BOLD : REGULAR)[c.charCodeAt(0) - 32] ?? 600), 0) * size) / 1000;

/** The rows of a text that breaks at a width, as CAD sets a paragraph. A word that is wider than the column stays whole. */
export function breakRows(s: string, size: number, wide: number): string[] {
  if (!(wide > 0) || lettersWidth(s, size) <= wide) return [s];
  const rows: string[] = [];
  let row = '';
  for (const word of s.split(' ')) {
    const more = row ? `${row} ${word}` : word;
    if (row && lettersWidth(more, size) > wide) {
      rows.push(row);
      row = word;
    } else row = more;
  }
  if (row) rows.push(row);
  return rows;
}
