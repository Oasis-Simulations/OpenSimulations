import { modelText, type ResolvedUnit, type UnitContext, type UnitSpec, type V3 } from '@openline3d/core';

/** Enclosures of the TS line: the first row whose current is enough. From the data sheet, table 1. */
const FRAMES: readonly { a: number; size: V3 }[] = [
  { a: 400, size: [0.762, 1.905, 0.508] },
  { a: 800, size: [0.914, 2.134, 0.61] },
];

/** Where the front parts sit, shared by the boxes a person can pick and the model that draws them. */
export interface Ts400Props extends Record<string, unknown> {
  tag: string;
  rating: string;
  /** middle of the controller, and of the hand crank below it, above the floor */
  controllerY: number;
  crankY: number;
}
export const CONTROLLER = { w: 0.28, h: 0.2 } as const;
export const PLATE = { w: 0.24, h: 0.07, fromTop: 0.12 } as const;
const CRANK = 0.16;

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, tag } = ctx.model.nodes.get(id)!;
  const a = node.rating?.a;
  const [w, h, d] = (FRAMES.find((f) => (a ?? 0) <= f.a) ?? FRAMES.at(-1)!).size;
  const props: Ts400Props = {
    tag,
    // a rating that the drawing does not give stays off the plate
    rating: [a && `${a} A`, node.rating?.v && `${node.rating.v} V`].filter(Boolean).join('  '),
    controllerY: h - 0.42,
    crankY: h - 0.78,
  };
  const front = d / 2;
  return {
    size: [w, h, d],
    parts: [
      { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
      { id, part: 'controller', center: [0, props.controllerY, front + 0.01], size: [CONTROLLER.w, CONTROLLER.h, 0.03] },
      { id, part: 'nameplate', center: [0, h - PLATE.fromTop, front + 0.002], size: [PLATE.w, PLATE.h, 0.006] },
      { id, part: 'handle', center: [0, props.crankY, front + 0.03], size: [CRANK, CRANK, 0.06] },
    ],
    // two line ports: the normal source first, then the emergency source
    ports: [
      { id, end: 'line', at: [-w * 0.3, h, -d * 0.2], entry: 'top' },
      { id, end: 'line', at: [w * 0.3, h, -d * 0.2], entry: 'top' },
      { id, end: 'load', at: [0, 0, -d * 0.2], entry: 'bottom' },
    ],
    props,
  };
}

export const acmeTs400Spec: UnitSpec = {
  kind: 'acme-ts400',
  title: 'Acme TS-400 transfer switch',
  // stands in for the open transfer switch, but only where the drawing names this maker and model
  replaces: 'ats',
  matches: (ctx) => /\bacme\s+ts-?\d*/i.test(modelText(ctx)),
  siting: 'floor',
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Acme TS data sheet, invented for this example',
      where: 'table 1',
      fact: 'Enclosure sizes to 400 A and to 800 A',
      basis: 'typical',
    },
    {
      doc: 'Acme TS data sheet, invented for this example',
      where: 'front view',
      fact: 'Controller, crank and plate on one door',
      basis: 'typical',
    },
    { doc: 'NFPA 70, table 110.26(A)(1)', fact: 'Working space in front, 1.07 m for 151 to 600 V to ground, condition 2', basis: 'typical' },
  ],
};
