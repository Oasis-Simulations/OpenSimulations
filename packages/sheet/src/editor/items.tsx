/** Wires and items as the editor draws them: no state, but what is selected and what is doubtful. */
import { memo, useMemo } from 'react';
import { ratingLines, type Model, type SheetNode } from '@openline3d/core';
import { typeWord } from '../names';
import { Brackets, Label, staticArt } from '../parts';
import { SymbolArt } from '../symbols';

export const EditWire = memo(function EditWire({ id, d, loose, picked, doubt }: { id: string; d: string; loose: boolean; picked: boolean; doubt: boolean }) {
  return (
    <g data-edge={id} className={`ols-ewire ${picked ? 'ols-picked' : ''} ${doubt ? 'ols-doubt' : ''} ${loose ? 'ols-loose' : ''}`}>
      <path className="ols-wide" d={d} />
      <path className="ols-wire ols-t-live" d={d} />
    </g>
  );
});

export const EditNode = memo(function EditNode({
  n,
  model,
  picked,
  aim,
  tab,
  doubt,
  shift,
}: {
  n: SheetNode;
  model: Model;
  picked: boolean;
  aim: boolean;
  tab: boolean;
  doubt?: number;
  shift?: string;
}) {
  const { node, tag } = model.nodes.get(n.id)!;
  const art = useMemo(() => staticArt(model, n), [model, n]);
  const [x, y, w, h] = n.box;
  const said = [
    `${typeWord(node.type)} ${tag}`,
    ...ratingLines(node),
    node.normal && `normally ${node.normal}`,
    doubt !== undefined && `read with ${Math.round(doubt * 100)} percent confidence, check it`,
  ];
  return (
    <g
      className={`ols-node ols-line-live ols-load-live ${picked ? 'ols-picked' : ''} ${aim ? 'ols-aim' : ''}`}
      data-id={n.id}
      role="button"
      tabIndex={tab ? 0 : -1}
      aria-pressed={picked}
      aria-label={said.filter(Boolean).join(', ')}
      transform={shift}
    >
      <rect className="ols-halo" x={x - 5} y={y - 5} width={w + 10} height={h + 10} rx={2} />
      <g transform={`translate(${n.x} ${n.y})`}>
        <SymbolArt
          {...art}
          ins={art.ins.map((i) => ({ ...i, tone: 'ols-e-live' }))}
          position={node.normal ?? 'closed'}
          source={node.type === 'sts' ? 's1' : 'normal'}
          upsMode="inverter"
        />
      </g>
      <rect className="ols-hit" x={x - 5} y={y - 6} width={w + 10} height={h + 12} />
      <Label n={n} />
      {doubt !== undefined && (
        <g className="ols-unsure">
          <rect x={x - 7} y={y - 7} width={w + 14} height={h + 14} rx={3} />
          <circle cx={x - 7} cy={y - 7} r={7} />
          <text x={x - 7} y={y - 3.2}>
            ?
          </text>
        </g>
      )}
      {picked && <Brackets box={n.box} />}
    </g>
  );
});
