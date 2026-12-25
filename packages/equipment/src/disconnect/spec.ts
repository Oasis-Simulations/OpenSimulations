import type { PartBox, ResolvedUnit, UnitContext, UnitPort, UnitSpec, V3 } from '@openline3d/core';
import { feeds, fedFrom } from '../shared/feeds';
import { breakerSizeFor, HUB, leverY, switchSizeFor } from './sizes';

export interface DisconnectProps extends Record<string, unknown> {
  /** frame amperes the box is sized by, or null when the drawing gives none */
  amps: number | null;
  form: 'lever' | 'toggle';
  /** second line of the nameplate */
  rating: string;
  from: string;
  to: string;
  outdoor: boolean;
}

const NAME = { breaker: 'BREAKER', switch: 'SWITCH', fuse: 'FUSED SWITCH' } as const;

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, vLine } = ctx.model.nodes.get(id)!;
  const r = node.rating ?? {};
  const amps = r.frameA ?? r.a ?? null;
  const breaker = node.type === 'breaker';
  const s = breaker ? breakerSizeFor(amps) : switchSizeFor(amps);
  const top = s.y0 + s.H;
  const x = s.W * 0.22;
  const z = -s.D * 0.08;
  const y = s.y0 + s.H * 0.5;
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, y, 0], size: [s.W, s.H, s.D] },
    ...ctx.ids.slice(1).map((n): PartBox => ({ id: n, part: 'cell', center: [0, y, s.D / 2 - 0.02], size: [s.W * 0.8, s.H * 0.3, 0.04] })),
  ];
  const handle: V3 = breaker ? [0, y, s.D / 2 + 0.02] : [s.W / 2 + s.outX / 2, s.y0 + leverY(s), s.D / 2 + 0.02];
  parts.push({ id, part: 'handle', center: handle, size: breaker ? [0.08, 0.14, 0.05] : [s.outX, 0.3, 0.2] });
  const ports: UnitPort[] = ctx.ids.flatMap((n): UnitPort[] => [
    { id: n, end: 'line', at: [-x, top + HUB, z], entry: 'top' },
    { id: n, end: 'load', at: [x, top + HUB, z], entry: 'top' },
  ]);
  const type = node.type === 'breaker' || node.type === 'fuse' ? node.type : 'switch';
  const props: DisconnectProps = {
    amps,
    form: breaker ? 'toggle' : 'lever',
    rating: [NAME[type], r.a && `${r.a} A`, r.frameA && r.frameA !== r.a && `${r.frameA} A FRAME`, vLine > 0 && `${vLine} V`, r.poles && `${r.poles}P`].filter(Boolean).join('  '),
    from: fedFrom(ctx.model, id),
    to: feeds(ctx.model, id, ctx.ids),
    outdoor: node.params?.where === 'roof' || node.params?.where === 'outdoor',
  };
  // above the largest wall box the cabinet stands on the floor
  return { size: [s.W, top + HUB, s.D], parts, ports, props, siting: s.a === null ? 'floor' : 'wall' };
}

export const disconnectSpec: UnitSpec = {
  kind: 'disconnect',
  title: 'Enclosed disconnect or breaker',
  siting: 'wall',
  clearance: { front: 0.91, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Siemens Canada Power Product Catalogue, section 3, heavy duty safety switches',
      where: 'pages 3-28 to 3-31, dimension drawings and tables; page 3-17, features',
      url: 'https://assets.new.siemens.com/siemens/assets/api/uuid:04ab75f7-a6fd-4b78-8f06-5a5d372ce55a/ca-si-lv-en-heavy-duty-switches-extract.pdf',
      fact: 'Safety switch box for 30 to 1200 A: height, width and depth, and the reach of the handle; drawn cover hinged on the left, red grip on the right side, three padlocks in OFF, door latch with a lock hole, nameplate on the cover',
      basis: 'verified',
    },
    {
      doc: 'Eaton CA008015EN switching devices catalogue, November 2021',
      where: 'page 35, heavy duty switches; photographs on pages 25 and 64',
      url: 'https://marselectric.com/assets/cf/b5/cfb5438e-9d86-46cc-94a5-ef3ae3d78c2e/eaton-switching-devices-catalogue-ca008015en-ca.pdf',
      fact: 'A second maker: 30 A 15.9 x 8.1 in, 200 A 27.6 x 15.9 in, 400 A 44.3 x 22.7 in, within 2 in of the sizes used here; 600 and 800 A boxes differ by up to 13 in. The position is read from the handle and an ON and OFF label beside it, not from a window in the cover.',
      basis: 'verified',
    },
    {
      doc: 'Eaton specification sheets SFDN225, SJDN250, SLG630 and SNDN1200, and CA08100003E page V2-T1-115',
      where: 'general specifications and photographs',
      fact: 'Enclosed breaker, general purpose, for the wall: 23.25 x 8.56 x 6.28 in to 225 A, 34.7 x 10.92 x 7.2 in at 250 A, 51.06 x 21.87 x 9.96 in to 600 A, 63.5 x 23 x 17.5 in to 1200 A. A flat cover held by screws, with the toggle of the breaker through an opening and a label beside it. It can be padlocked in OFF.',
      basis: 'verified',
    },
    {
      doc: 'Siemens SIB 2.7-7A, information and instruction guide for JD and LD molded case breakers',
      where: 'general information, circuit breaker operation',
      url: 'https://support.trane.com/hc/en-us/article_attachments/24563405641869',
      fact: 'The handle has three positions. After a trip it stands between ON and OFF, and it must go to the far end of OFF before it closes again.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'Above 1200 A a floor-standing cabinet 40 x 90 x 24 in. Top of a wall box at 1.75 m, so that the handle stays below 2.0 m.',
      basis: 'typical',
    },
    {
      doc: 'Common practice',
      fact: 'A switch, with or without fuses, has no trip unit: a blown fuse leaves the handle where it was put.',
      basis: 'typical',
    },
  ],
};
