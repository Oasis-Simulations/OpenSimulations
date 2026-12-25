import { built, Parts, Pick, type UnitModelProps } from '@openline3d/scene-kit';
import { useNode } from '@openline3d/session';
import { LabelSheet } from '../shared/labelSheet';
import { breakerSizeFor, switchSizeFor } from './sizes';
import type { DisconnectProps } from './spec';
import { drawSwitchBox, SwitchHandle } from './switchBox';

export function Disconnect({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as unknown as DisconnectProps;
  const s = p.form === 'toggle' ? breakerSizeFor(p.amps) : switchSizeFor(p.amps);
  const view = useNode(id);
  const position = view?.position;
  // a loose fuse has no position of its own and stays in the circuit
  const closed = position === undefined || position === 'closed';
  const from = p.from && `FED FROM ${p.from}`;
  const parts = built(`disconnect|${unit.tag}|${JSON.stringify(p)}`, (b) => {
    const plate = [unit.tag, p.rating, [from, p.to && `FEEDS ${p.to}`].filter(Boolean).join('   ')].filter(Boolean);
    drawSwitchBox(b, new LabelSheet(1024, 512, 2800), s, p.form, { plate, sign: ['Hazardous voltage', 'Line side can be live when OFF'] }, [-s.W * 0.22, s.W * 0.22], p.outdoor);
  });
  return (
    <Pick id={id}>
      <group position={[0, s.y0, 0]}>
        <Parts parts={parts} />
        <SwitchHandle s={s} form={p.form} closed={closed} tripped={position === 'tripped'} known={view?.positionKnown ?? true} />
      </group>
    </Pick>
  );
}
