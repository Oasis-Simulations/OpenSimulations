/** The numbered notes of a sheet: under a heading, in one or more columns, wrapped by hand. */
import { plain } from '../limits';
import type { Line } from './words';

const HEAD = /^(GENERAL\s+|KEY(ED)?\s*|DRAWING\s+|SHEET\s+|ELECTRICAL\s+|ONE[- ]LINE\s+)*NOTES?\s*:?$/i;
const NUMBERED = /^(\d{1,2})\s?[.)]\s*(.*)$/;
/** As many as a document holds without becoming a specification. */
const MOST = 60;

export interface Note {
  text: string;
  lines: Line[];
}

export function readNotes(lines: readonly Line[]): Note[] {
  const flat = lines.filter((l) => l.rot < 4 || l.rot > 356);
  const out: Note[] = [];
  const used = new Set<Line>();
  for (const head of flat.filter((l) => HEAD.test(l.s))) {
    // the notes can be smaller than their heading, and the heading can stand over the middle of them
    const h = head.h;
    const starts = flat.filter((l) => NUMBERED.test(l.s) && !used.has(l) && l.h < 1.3 * h && l.h > 0.4 * h);
    const number = (l: Line) => Number(NUMBERED.exec(l.s)![1]);
    const first = starts
      .filter((l) => number(l) === 1 && l.box[1] >= head.box[3] - 0.3 * h && l.box[1] - head.box[3] < 5 * h && l.box[0] < head.box[2] + 2 * h && l.box[2] > head.box[0] - 2 * h)
      .sort((a, b) => a.box[1] - b.box[1])[0];
    let at = first;
    for (let n = 1; at && out.length < MOST; n++) {
      const own = [at];
      // the number can stand in a column of its own, and the text begins further to the right
      const num = at;
      const body = NUMBERED.exec(at.s)![2]
        ? null
        : flat
            .filter((l) => !used.has(l) && l !== num && Math.abs(l.box[3] - num.box[3]) < 0.5 * num.h && l.box[0] > num.box[2] && l.box[0] - num.box[2] < 6 * num.h)
            .sort((a, b) => a.box[0] - b.box[0])[0];
      if (body) own.push(body);
      let last = at;
      // the text of the note: lines right under each other, that begin at the number or a little to the right
      for (;;) {
        const next: Line | undefined = flat
          .filter(
            (l) =>
              !used.has(l) &&
              !own.includes(l) &&
              !HEAD.test(l.s) &&
              !(NUMBERED.test(l.s) && Math.abs(l.box[0] - at!.box[0]) < 0.8 * l.h) &&
              Math.abs(l.h - at!.h) < 0.2 * at!.h &&
              l.box[1] > last.box[1] + 0.5 * l.h &&
              l.box[1] - last.box[3] < 1.1 * l.h &&
              l.box[0] > at!.box[0] - 0.5 * l.h &&
              l.box[0] < (body ?? at!).box[0] + 5 * l.h,
          )
          .sort((a, b) => a.box[1] - b.box[1])[0];
        if (!next || own.length > 30) break;
        own.push(next);
        last = next;
      }
      own.forEach((l) => used.add(l));
      const text = own
        .map((l, i) => (i ? l.s : NUMBERED.exec(l.s)![2]!))
        .join(' ')
        .trim();
      if (text) out.push({ text: plain(text, 390), lines: own });
      const from = at;
      at = starts
        .filter((l) => !used.has(l) && number(l) === n + 1)
        .map((l) => {
          const under = Math.abs(l.box[0] - from.box[0]) < 2 * l.h && l.box[1] > last.box[1];
          const beside = l.box[0] > from.box[0] + 5 * l.h && l.box[1] > head.box[1] - 2 * h;
          return { l, g: under ? l.box[1] - last.box[3] : beside ? 20 * h + (l.box[0] - from.box[0]) : Infinity };
        })
        .filter((x) => x.g < 200 * h)
        .sort((a, b) => a.g - b.g)[0]?.l;
    }
  }
  return out;
}
