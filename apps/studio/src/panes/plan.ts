/** The room of the open one-line with the equipment that is chosen, and what each choice puts into it. */
import { useEffect, useMemo, useRef } from 'react';
import { modelText, type Model } from '@openline3d/core';
import { compileRoom, type BuiltRoom } from '@openline3d/layout';
import { useSession } from '@openline3d/session';
import { useStudio, useUi } from '../app/studio';
import { ALL_PACKS, OPEN_UNITS, type PackUnit, type Swap } from '../app/ui';
import { packs, registryFor } from './registry';

/** By the items of the model: a new name or a confirmed reading gives a new model and leaves the room as it is. */
const plans = new WeakMap<Model['nodes'], Map<string, BuiltRoom>>();
/** Compiled once for each choice, because a visitor goes back and forth between two of them. */
export function planOf(model: Model, choice: string): BuiltRoom {
  let of = plans.get(model.nodes);
  if (!of) plans.set(model.nodes, (of = new Map()));
  let plan = of.get(choice);
  if (!plan) of.set(choice, (plan = compileRoom(model, registryFor(choice).catalog)));
  return plan;
}

/** The units of a pack in a room, with the product that each of them shows. */
export function packUnits(model: Model, choice: string): PackUnit[] {
  if (choice === OPEN_UNITS) return [];
  const registry = registryFor(choice);
  return planOf(model, choice).units.flatMap((u): PackUnit[] => {
    const spec = registry.unit(u.kind)?.spec;
    if (!spec?.replaces) return [];
    const asked = modelText({ model, ids: u.ids, assembly: u.assembly ? model.assemblies.get(u.assembly) : undefined });
    const product = 'product' in spec && typeof spec.product === 'string' ? spec.product : spec.title;
    return [{ key: u.key, ids: u.assembly ? [u.assembly, ...u.ids] : u.ids, product, asked: asked || null }];
  });
}

/** What another choice of equipment changed. A unit counts when another model stands for it now. */
export function swapOf(model: Model, from: string, to: string): Swap {
  const was = new Map(planOf(model, from).units.map((u) => [u.key, u.kind]));
  const { units } = planOf(model, to);
  return { from, to, total: units.length, changed: units.filter((u) => was.get(u.key) !== u.kind).map((u) => u.key) };
}

/** The plan of the room now. Tells the rest of the page what was assumed, and which units came from a pack. */
export function useRoomPlan(): BuiltRoom {
  const { ui } = useStudio();
  const model = useSession((s) => s.model);
  const equipment = useUi((s) => s.equipment);
  const plan = useMemo(() => planOf(model, equipment), [model, equipment]);
  const before = useRef({ nodes: model.nodes, equipment });
  useEffect(() => {
    const was = before.current;
    before.current = { nodes: model.nodes, equipment };
    const swap = was.nodes === model.nodes && was.equipment !== equipment ? swapOf(model, was.equipment, equipment) : null;
    ui.setState({
      roomNotes: plan.notes,
      packs: packs.map((p) => ({ id: p.id, name: p.name, units: p.units.length })),
      packUnits: packUnits(model, equipment),
      // also what the other choice would show, so that the panel can offer it
      packOffers: packs.length ? packUnits(model, equipment === OPEN_UNITS ? ALL_PACKS : equipment).flatMap((u) => u.ids) : [],
      swap,
    });
  }, [ui, plan, model, equipment]);
  return plan;
}
