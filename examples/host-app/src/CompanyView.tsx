// The 2D view that the company has already. It knows nothing about the room.
import type { Drawing, Reading } from './company';

interface Props {
  drawing: Drawing;
  readings: Record<string, Reading>;
  selected: string | null;
  onSelect(id: string): void;
}

export function CompanyView({ drawing, readings, selected, onSelect }: Props) {
  const at = new Map(drawing.items.map((i) => [i.id, i]));
  // a click in the room can select a whole cabinet; here that marks everything in it
  const marked = (id: string, gear?: string) => selected !== null && (selected === id || selected === gear);
  return (
    <svg viewBox="0 0 440 650" role="group" aria-label={drawing.site}>
      {drawing.links.map((l) => {
        const [a, b] = [at.get(l.from)!, at.get(l.to)!];
        return <path key={l.from + l.to} d={`M${a.x} ${a.y}V${(a.y + b.y) / 2}H${b.x}V${b.y}`} className="link" />;
      })}
      {drawing.items.map((i) => {
        const r = readings[i.id];
        return (
          <g key={i.id} transform={`translate(${i.x} ${i.y})`} onClick={() => onSelect(i.id)} className="item" data-id={i.id} data-marked={marked(i.id, i.gear) || undefined}>
            {i.cat === 'BUS' ? (
              <rect x={-34} y={-4} width={68} height={8} />
            ) : (
              <rect x={-11} y={-11} width={22} height={22} rx={i.cat === 'CB' ? 0 : 11} data-open={r?.status === 'O' || undefined} />
            )}
            <text x={i.cat === 'BUS' ? 40 : 17} y={4}>
              {i.tagNo}
              {r?.locks ? ` (${r.locks} locks)` : ''}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
