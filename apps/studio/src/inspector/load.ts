import { amps, ratedLoadKw, volts, type Model } from '@openline3d/core';
import type { NodeView } from '@openline3d/session';

/** Whether anybody said how much a load takes: the one-line, or a person who set it. Without that the plant has a 0 that means nothing. */
export const powerGiven = (model: Model, id: string, set: number): boolean => set > 0 || ratedLoadKw(model.nodes.get(id)!) !== null;

/** The range of the control of a load, up to half above its rating, in steps that a hand can hit. */
export function levelOf(rated: number): { max: number; step: number } {
  const most = rated * 1.5;
  if (most > 5) return { max: Math.round(most), step: most > 200 ? 5 : most > 40 ? 1 : 0.5 };
  const step = Math.max(0.001, 10 ** Math.floor(Math.log10(most / 20)));
  return { max: Math.max(step, Number((Math.ceil(most / step - 1e-9) * step).toPrecision(6))), step };
}

/** What the plant is asked for and what it gets. A load bank is there to test with: counted in, it would look like a load that somebody misses. */
export function loadOf(model: Model, set: Readonly<Record<string, number>>, views: Readonly<Record<string, Pick<NodeView, 'kw' | 'tone' | 'kwKnown'>>>) {
  const all = model.doc.nodes.filter((n) => n.type === 'load');
  const loads = all.filter((n) => n.load !== 'load-bank');
  // what nobody knows is not served, and not called off either
  const sure = (n: { id: string }) => views[n.id]!.tone !== 'unknown' && views[n.id]!.kwKnown;
  /** the loads for which nobody gave a power */
  const open = loads.filter((n) => !powerGiven(model, n.id, set[n.id] ?? 0));
  return {
    loads,
    /** some loads are left out of `served`, because nobody knows about them */
    hazy: !loads.every(sure),
    /** the load banks that take power now */
    banks: all.filter((n) => n.load === 'load-bank' && views[n.id]!.kw > 0),
    open,
    /** null when a load has no power: then nobody knows what the plant is asked for */
    asked: open.length ? null : loads.reduce((sum, n) => sum + (set[n.id] ?? 0), 0),
    served: loads.filter(sure).reduce((sum, n) => sum + views[n.id]!.kw, 0),
  };
}

/** Power without a voltage in the one-line: the plant then has 0 A for a load that is there. */
export const noVoltage = (v: { amps: number; kw: number }): boolean => v.amps === 0 && v.kw > 0;
/** The current in words, and never 0 A beside a load. */
export const currentText = (v: { amps: number; kw: number }): string => (noVoltage(v) ? 'no voltage given' : amps(v.amps));
/** The voltage of a generator. The engine model works on a base of 480 V, so without the rated voltage of the document there is only a share of nobody knows what. */
export const outputVolts = (v: number, rated: number | null | undefined): string => (rated ? volts((v * rated) / 480) : 'no voltage given');
