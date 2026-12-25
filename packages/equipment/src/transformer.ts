/** What the two kinds of transformer have in common: the facts of the document, and the lines of the nameplate. */
import { voltsPair } from '@openline3d/core';

export interface TransformerProps extends Record<string, unknown> {
  kva: number | null;
  /** of the side that is fed, and of the side of the loads: the higher one comes second on a step-up unit */
  vHigh: number;
  vLow: number;
  zPct: number | null;
  from: string;
  /** what the picture cannot follow, printed on the unit; empty when it follows a table */
  note: string;
}
export interface TransformerText extends TransformerProps {
  tag: string;
}
export const nameplate = (t: TransformerText): string[] =>
  [
    t.tag,
    [t.kva && `${Number(t.kva.toFixed(1))} kVA`, voltsPair(t.vHigh, t.vLow)].filter(Boolean).join('   '),
    [t.zPct && `${t.zPct}% Z`, t.from && `FED FROM ${t.from}`].filter(Boolean).join('   '),
  ].filter(Boolean);
