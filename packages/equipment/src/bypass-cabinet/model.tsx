import { useMemo } from 'react';
import type { Model, PlacedUnit } from '@openline3d/core';
import { darkSteel, type UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { fillers, groupBreaker, gutters, largeBreaker, vents } from '../shared/lineup/boardParts';
import { stateLamp } from '../shared/lineup/breaker';
import { legend, METER } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { print } from '../shared/lineup/prints';
import { cover, door, louvres } from '../shared/lineup/steel';
import { drawMimic, mimic } from './mimic';

export function BypassCabinet({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, p, h, d } = m;

  m.sections.forEach((s, i) => {
    const [l, r] = m.edges(i);
    const cx = (l + r) / 2;
    m.frame(i, d * 0.55);
    vents(m, i, p.foot as number);
    m.rearSheets(i);
    const grouped = s.cells.some((c) => c.id && p.faces[c.id] === 'mccb');
    if (grouped) gutters(m, i, s.cells[s.cells.length - 1]!.y0, s.cells[0]!.y1);
    s.cells.forEach((c) => {
      const my = (c.y0 + c.y1) / 2;
      if (c.id) {
        const face = p.faces[c.id];
        if (face === 'mccb') groupBreaker(m, i, c);
        else if (face === 'other') {
          door(b, l, r, c.y0, c.y1, zf);
          m.devicePlate(c.id, cx, c.y1 - 0.1, 0.34, 0.08, '');
        } else largeBreaker(m, i, c);
      } else if (grouped) fillers(m, i, c.y0, c.y1);
      else if (c.use === 'instrument') {
        door(b, l, r, c.y0, c.y1, zf);
        // the diagram, with a meter for the output bus beside it
        const bus = p.buses[0]?.id ?? unit.ids[0]!;
        const mw = METER.w + 0.05;
        const W = r - l - 0.13 - mw;
        const H = c.y1 - c.y0 - 0.08;
        const x = l + 0.045 + W / 2;
        const plan = mimic(model, unit.ids, W, H);
        b.box(darkSteel(), W + 0.006, H + 0.006, 0.002, [x, my, zf + 0.001]);
        tags.put(b, 'mimic', W, H, drawMimic(plan, W, H), [x, my, zf + 0.0031]);
        for (const q of plan.symbols) m.live(q.id, x + q.x, my + q.y, (g, v) => stateLamp(g, v, q.s * 0.3));
        const mx = x + W / 2 + 0.028 + METER.w / 2;
        m.meterAt(bus, mx, my + 0.1);
        legend(b, tags, 'OUTPUT METER', 0.1, 0.014, [mx, my + 0.1 + METER.h / 2 + 0.018, zf]);
        print(b, 'two-sources', [mx, my - 0.12, zf + 0.001], 0.145);
      } else {
        cover(b, l, r, c.y0, c.y1, zf);
        if (c.y1 - c.y0 > 0.4) louvres(b, cx, my, (r - l) * 0.55, 6, zf);
      }
    });
  });
  const first = m.sections[0]!;
  m.title('BYPASS CABINET', p.xs[0]! + first.width / 2, h - p.topBand * 0.46, Math.min(0.5, first.width * 0.62), 0.1);
  m.busPlates(h - p.topBand * 0.4);
  m.ends(d > 0.8 ? [d / 2] : []);
  return m.done();
}
