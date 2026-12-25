import { useMemo } from 'react';
import type { Model, PlacedUnit } from '@openline3d/core';
import type { UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { fillers, groupBreaker, gutters, largeBreaker, meterDoor, vents } from '../shared/lineup/boardParts';
import { controlSwitch, legend } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { print } from '../shared/lineup/prints';
import { cover, door, louvres } from '../shared/lineup/steel';

export function Switchboard({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, p, h, d } = m;
  const foot = p.foot as number;

  m.sections.forEach((s, i) => {
    const [l, r] = m.edges(i);
    const cx = (l + r) / 2;
    m.frame(i, d * 0.55, true);
    vents(m, i, foot);
    m.rearSheets(i);
    const grouped = s.cells.some((c) => c.id && p.faces[c.id] === 'mccb') || s.use === 'blank';
    if (grouped) gutters(m, i, s.cells[s.cells.length - 1]!.y0, s.cells[0]!.y1);
    s.cells.forEach((c) => {
      const my = (c.y0 + c.y1) / 2;
      const main = s.cells.find((x) => x.id)?.id ?? p.buses[0]?.id ?? unit.ids[0]!;
      if (c.id) {
        const face = p.faces[c.id];
        if (face === 'mccb') groupBreaker(m, i, c);
        else if (face === 'other') {
          door(b, l, r, c.y0, c.y1, zf);
          m.devicePlate(c.id, cx, c.y1 - 0.1, 0.34, 0.08, '');
        } else largeBreaker(m, i, c);
      } else if (grouped) fillers(m, i, c.y0, c.y1);
      else if (c.use === 'metering') {
        meterDoor(m, i, c, main);
        print(b, 'arc', [l + 0.09, c.y1 - 0.07, zf + 0.001]);
      } else if (c.use === 'instrument') {
        door(b, l, r, c.y0, c.y1, zf);
        if (m.auto.has(main)) {
          m.at(cx, my, (q) => controlSwitch(q, 0.6));
          legend(b, tags, 'TRANSFER CONTROL', 0.12, 0.014, [cx, my + 0.06, zf]);
        }
        print(b, 'two-sources', [l + 0.11, c.y1 - 0.07, zf + 0.001]);
      } else if (c.use === 'cable') {
        // tall covers of a pull section, in two pieces so that one person can lift each
        cover(b, l, r, c.y0, my, zf);
        cover(b, l, r, my, c.y1, zf);
        print(b, 'danger', [cx, c.y1 - 0.2, zf + 0.001], 0.2);
        legend(b, tags, 'INCOMING CABLE SECTION', 0.24, 0.02, [cx, c.y1 - 0.31, zf]);
      } else {
        cover(b, l, r, c.y0, c.y1, zf);
        if (r - l > 0.8) louvres(b, cx, my, (r - l) * 0.55, 6, zf);
      }
    });
  });
  const first = m.sections[0]!;
  m.title('SWITCHBOARD', p.xs[0]! + first.width / 2, h - p.topBand * 0.46, Math.min(0.5, first.width * 0.62), 0.1);
  m.busPlates(h - p.topBand * 0.4);
  m.ends(d > 0.8 ? [d / 2] : []);
  return m.done();
}
