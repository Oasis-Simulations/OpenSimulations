/**
 * Which page of a drawing set is the one-line. Words are read on every page, because that is
 * cheap. Lines are read only on the few pages whose words fit best.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { hint, isProse, read } from './grammar';
import { LIMITS, type Budget } from './limits';
import { toLines } from './find/words';
import { readTexts } from './read/pdf';

export interface PageInfo {
  page: number;
  /** the line of text that names the drawing, when one was found */
  title: string;
  /** how well the words fit a one-line; only good for comparing pages of one file */
  score: number;
  /** no words at all: a scan, or letters drawn as lines */
  silent: boolean;
}

const NAME = /\b(ONE|SINGLE|1)[-\s]?LINES?\b|\bSLD\b|\bRISER\b/i;
const OTHER = /\b(THREE|3)[-\s]?LINE\b|\bSCHEMATIC\b|\bWIRING DIAGRAM\b|\bINTERFACE BOARD\b|\bTERMINAL (STRIPS?|BLOCKS?|BOARD)\b|\bCONTROL WIRING\b/i;
const INDEX = /\b(SHEET|DRAWING)\s+(INDEX|LIST)\b|\bINDEX OF (DRAWINGS|SHEETS)\b|\bLIST OF (DRAWINGS|SHEETS)\b|\bTABLE OF CONTENTS\b/i;
const SHEET_NO = /^[A-Z]{1,3}-?\d{1,3}(\.\d{1,2})?[A-Z]?$/;

/** `most` keeps the search for the one-line short. A list for a person has every page. */
export async function listPages(doc: PDFDocumentProxy, budget: Budget, most: number = LIMITS.pages): Promise<PageInfo[]> {
  const out: PageInfo[] = [];
  const n = Math.min(doc.numPages, most);
  for (let i = 1; i <= n; i++) {
    await budget.pause();
    budget.report((0.4 * i) / n, `Looking for the one-line: page ${i} of ${doc.numPages}`);
    const page = await doc.getPage(i);
    const { texts, drawn } = await readTexts(page, budget);
    out.push({ page: i, ...rate(toLines([...texts, ...drawn]).map((l) => ({ s: l.s, h: l.h }))) });
    page.cleanup();
  }
  return out;
}

export function rate(lines: readonly { s: string; h: number }[]): Omit<PageInfo, 'page'> {
  if (lines.length < 5) return { title: '', score: 0, silent: true };
  const named = lines.filter((l) => NAME.test(l.s) && l.s.length < 90 && !isProse(l.s)).sort((a, b) => b.h - a.h);
  let rated = 0;
  let gear = 0;
  let prose = 0;
  let numbers = 0;
  for (const l of lines) {
    if (isProse(l.s)) prose++;
    if (SHEET_NO.test(l.s)) numbers++;
    if (l.s.length > 60) continue;
    const r = read(l.s);
    if (r.share > 0.5 && Object.keys(r.rating).length) rated++;
    const h = hint(l.s);
    if (h && h.sure > 0.7 && l.s.length < 32) gear++;
  }
  let score = Math.min(rated, 40) / 5 + Math.min(gear, 30) / 5;
  if (named.length) score += 6 + Math.min(named.length, 4) * 0.5;
  if (named[0] && /\bDEMO(LITION)?\b/i.test(named[0].s)) score -= 4;
  // `ONE-LINE SYMBOLS` is the key to the drawing, and has one of everything
  if (named[0] && /\bLEGENDS?\b|\bSYMBOLS?\b|\bABBREVIATIONS?\b/i.test(named[0].s)) score -= 10;
  if (lines.some((l) => OTHER.test(l.s) && l.s.length < 60)) score -= 2;
  // a list of sheets names the one-line without being it
  if (lines.some((l) => INDEX.test(l.s))) score -= 8;
  else if (numbers > 25) score -= 4;
  score -= 8 * (prose / lines.length) + Math.min(prose, 40) / 10;
  return { title: named[0]?.s ?? '', score: Math.round(score * 10) / 10, silent: false };
}

/** The pages worth reading in full, best first. */
export function shortlist(pages: readonly PageInfo[], max = 3): PageInfo[] {
  const by = [...pages].sort((a, b) => b.score - a.score || a.page - b.page);
  const top = by[0];
  if (!top) return [];
  if (top.score < 2) {
    // The words decide nothing: look at the first pages themselves.
    const silent = pages.filter((p) => p.silent);
    return [...new Set([...by.filter((p) => !p.silent && p.score > 0), ...silent, ...by])].slice(0, max + 1);
  }
  return by.filter((p) => p.score >= 0.55 * top.score).slice(0, max);
}

export interface Tried {
  title: string;
  /** connected items that the reader is sure of */
  good: number;
}

/**
 * Whether a page further down the list is to be opened in place of the one before it. The words
 * chose the order, and a title says more than a count of lines: strips of terminals and tables
 * have many lines, and can look like many small buses. So the first page keeps its place until
 * it holds next to nothing and the other holds a lot.
 */
export function takesOver(next: Tried, best: Tried): boolean {
  if (best.good === 0) return next.good > 0;
  if (best.title && !next.title) return next.good >= 10 && next.good > 3 * best.good;
  return next.good >= best.good + 5 && next.good > 1.5 * best.good;
}
