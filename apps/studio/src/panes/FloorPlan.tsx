import { useEffect, useMemo, useRef } from 'react';
import { planSvg } from '@openline3d/layout';
import { useSession } from '@openline3d/session';
import { select } from '../app/actions';
import { useStudio } from '../app/studio';
import { useRoomPlan } from './plan';

/** The room from above, for a browser without WebGL. Units can still be selected. */
export function FloorPlan() {
  const studio = useStudio();
  const selected = useSession((s) => s.selected);
  const ref = useRef<HTMLDivElement>(null);
  const plan = useRoomPlan();
  const svg = useMemo(() => planSvg(plan, { dims: false, start: false }), [plan]);
  useEffect(() => {
    const unit = plan.units.find((u) => selected !== null && (u.assembly === selected || u.ids.includes(selected)));
    for (const g of ref.current!.querySelectorAll('.units [data-unit]')) g.toggleAttribute('data-on', g.getAttribute('data-unit') === unit?.key);
  }, [plan, svg, selected]);
  return (
    <div
      ref={ref}
      className="floor-plan"
      onClick={(e) => {
        // cable trays and room names are drawn over the units
        const hits = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest('.units [data-unit]'));
        const key = hits.find((g) => g !== null)?.getAttribute('data-unit');
        const unit = plan.units.find((u) => u.key === key);
        if (unit) select(studio, unit.assembly ?? unit.ids[0]!);
      }}
      // drawn by the layout package, which escapes every text of the document
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
