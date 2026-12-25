/** Fields of what is selected in the editor. A field is one undo step: it commits on Enter or when left. */
import { useId, useState, type ReactNode } from 'react';
import {
  ASSEMBLY_KINDS,
  ASSEMBLY_NAMES,
  LOAD_KINDS,
  NODE_TYPES,
  SWITCHING,
  type LoadKind,
  type Model,
  type NodeType,
  type OneLine,
  type OneLineEdge,
  type OneLineNode,
  type PortName,
} from '@openline3d/core';
import * as edit from './edit';
import { typeWord } from './names';

type RatingKey = keyof NonNullable<OneLineNode['rating']>;
const RATINGS: Readonly<Record<NodeType, readonly RatingKey[]>> = {
  utility: ['v', 'ka'],
  generator: ['kw', 'kva', 'v'],
  transformer: ['kva', 'v', 'vSecondary', 'zPct'],
  bus: ['a', 'v', 'ka'],
  breaker: ['a', 'frameA', 'v', 'poles'],
  switch: ['a', 'v', 'poles'],
  fuse: ['a', 'v', 'poles'],
  ats: ['a', 'v'],
  sts: ['a', 'v'],
  ups: ['kw', 'kva', 'v', 'vSecondary'],
  battery: ['v'],
  pdu: ['kva', 'v', 'vSecondary'],
  panel: ['a', 'v'],
  load: ['kw', 'v'],
};
const RATING_NAMES: Partial<Record<RatingKey, readonly [string, string]>> = {
  v: ['Voltage', 'V'],
  vSecondary: ['Secondary voltage', 'V'],
  a: ['Rating', 'A'],
  frameA: ['Frame', 'A'],
  kva: ['Capacity', 'kVA'],
  kw: ['Power', 'kW'],
  ka: ['Short-circuit rating', 'kA'],
  zPct: ['Impedance', '%'],
  poles: ['Poles', ''],
};
const LOAD_NAMES: Readonly<Record<LoadKind, string>> = {
  'rack-row': 'Row of racks',
  crah: 'Air handler (CRAH)',
  chiller: 'Chiller',
  pump: 'Pump',
  motor: 'Motor',
  lighting: 'Lighting',
  elevator: 'Elevator',
  'ev-charger': 'Vehicle charger',
  'load-bank': 'Load bank',
  generic: 'Other',
};
const WINDINGS = ['delta-wye', 'delta-delta', 'wye-wye', 'wye-delta'] as const;

/** `undefined`: empty. `null`: the selected items differ. */
type Value = string | null | undefined;

function Field({
  label,
  value,
  unit,
  onCommit,
  check,
  list,
  known,
}: {
  label: string;
  /** what the model works out when nothing is given */
  known?: string;
  value: Value;
  unit?: string;
  onCommit(text: string): void;
  check?(text: string): string | null;
  list?: readonly string[];
}) {
  const id = useId();
  const [seen, setSeen] = useState(value);
  const [text, setText] = useState(value ?? '');
  if (seen !== value) {
    setSeen(value);
    setText(value ?? '');
  }
  const wrong = text !== (value ?? '') && text.trim() ? (check?.(text) ?? null) : null;
  const commit = () => {
    if (text === (value ?? '')) return;
    if (wrong) return;
    onCommit(text.trim());
  };
  return (
    <div className="ols-field">
      <label htmlFor={id}>{label}</label>
      <span className="ols-input">
        <input
          id={id}
          value={text}
          placeholder={value === null ? 'Different values' : (known ?? '')}
          aria-invalid={!!wrong}
          aria-describedby={wrong ? `${id}w` : undefined}
          list={list?.length ? `${id}l` : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => (wrong ? setText(value ?? '') : commit())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') setText(value ?? '');
            else return;
            e.stopPropagation();
          }}
        />
        {unit && <span aria-hidden="true">{unit}</span>}
      </span>
      {list && list.length > 0 && (
        <datalist id={`${id}l`}>
          {list.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
      {wrong && (
        <p className="ols-wrong" id={`${id}w`}>
          {wrong}
        </p>
      )}
    </div>
  );
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T | null; options: readonly (readonly [T, string])[]; onPick(v: T): void }) {
  const id = useId();
  return (
    <div className="ols-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ' '} onChange={(e) => onPick(e.target.value as T)}>
        {value === null && (
          <option value=" " disabled>
            Different values
          </option>
        )}
        {options.map(([v, word]) => (
          <option key={v} value={v}>
            {word}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The value all share, or null. */
function same<T>(nodes: readonly OneLineNode[], get: (n: OneLineNode) => T): T | null {
  const first = get(nodes[0]!);
  return nodes.every((n) => get(n) === first) ? first : null;
}
const num = (v: number | undefined | null) => (v === undefined || v === null ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 3 }));

export interface InspectorProps {
  doc: OneLine;
  model: Model;
  ids: ReadonlySet<string>;
  edgeId: string | null;
  barHalf: number;
  onChange(doc: OneLine): void;
  onSay(text: string): void;
  onSelect(ids: string[], edgeId?: string): void;
}

export function Inspector(p: InspectorProps) {
  const nodes = p.doc.nodes.filter((n) => p.ids.has(n.id));
  if (nodes.length) return <NodeFields {...p} nodes={nodes} />;
  const edge = p.doc.edges.find((e) => e.id === p.edgeId);
  if (edge) return <EdgeFields {...p} edge={edge} />;
  return (
    <section className="ols-section">
      <h3>Nothing selected</h3>
      <p>Select an item or a wire to change it. Drag an item to move it. To connect, select an item and drag from one of its dots to another item.</p>
    </section>
  );
}

function NodeFields({ doc, model, ids, nodes, barHalf, onChange, onSay, onSelect }: InspectorProps & { nodes: OneLineNode[] }) {
  const one = nodes.length === 1 ? nodes[0]! : null;
  const type = same(nodes, (n) => n.type);
  const switching = nodes.every((n) => SWITCHING.has(n.type));
  const set = (patch: edit.NodePatch) => onChange(edit.patchNodes(doc, ids, patch));
  const lineup = same(nodes, (n) => n.in ?? '');
  const asm = lineup ? doc.assemblies.find((a) => a.id === lineup) : undefined;
  const keys = type ? RATINGS[type] : (['v'] as const);
  const sides = [...new Set(doc.nodes.flatMap((n) => (n.side ? [n.side] : [])))].sort();
  return (
    <section className="ols-section" aria-label="Selected item">
      <h3>{one ? `${typeWord(one.type)} ${one.tag ?? one.id}` : `${nodes.length} items`}</h3>
      <div className="ols-fields">
        {one && <Field label="Tag" value={one.tag ?? one.id} onCommit={(t) => set({ tag: t.slice(0, 64) || undefined })} />}
        {one && (
          <Choice
            label="Type"
            value={one.type}
            options={NODE_TYPES.map((t) => [t, typeWord(t)] as const)}
            onPick={(t) => {
              const kept = edit.typeKept(doc, one.id, t);
              if (kept) onSay(kept);
              else onChange(edit.setType(doc, one.id, t, barHalf));
            }}
          />
        )}
        {type === 'load' && (
          <Choice
            label="Kind of load"
            value={same(nodes, (n) => n.load ?? 'generic')}
            options={LOAD_KINDS.map((k) => [k, LOAD_NAMES[k]] as const)}
            onPick={(load) => set({ load })}
          />
        )}
        {switching && (
          <Choice
            label="Normal position"
            value={same(nodes, (n) => n.normal ?? 'closed')}
            options={[
              ['closed', 'Closed'],
              ['open', 'Open'],
            ]}
            onPick={(normal) => set({ normal })}
          />
        )}
        {keys.map((k) => {
          const [name, unit] = RATING_NAMES[k]!;
          const v = same(nodes, (n) => n.rating?.[k] ?? undefined);
          const read = (t: string) => {
            const q = edit.readQuantity(t, unit);
            return q !== null && k === 'poles' && ![1, 2, 3, 4].includes(q) ? null : q;
          };
          return (
            <Field
              key={k}
              label={k === 'v' && type === 'transformer' ? 'Primary voltage' : name}
              unit={unit}
              value={v === null ? null : num(v)}
              known={one && (k === 'v' || k === 'vSecondary') ? num((k === 'v' ? model.nodes.get(one.id)!.vLine : model.nodes.get(one.id)!.vLoad) || undefined) : undefined}
              check={(t) =>
                read(t) === null
                  ? k === 'poles'
                    ? 'Use 1, 2, 3 or 4.'
                    : `Use a number, such as ${unit === 'V' ? '480 or 13.8 kV' : unit === '%' ? '5.75' : unit === 'kA' ? '65' : `400 or 1,200 ${unit}`}.`
                  : null
              }
              onCommit={(t) => set({ rating: { [k]: t ? (read(t) ?? undefined) : undefined } })}
            />
          );
        })}
        {type === 'transformer' && (
          <Choice
            label="Windings"
            value={same(nodes, (n) => String(n.params?.windings ?? ''))}
            options={[['', 'Not given'], ...WINDINGS.map((w) => [w, w[0]!.toUpperCase() + w.slice(1)] as const)]}
            onPick={(w) => onChange(edit.setWindings(doc, ids, w || undefined))}
          />
        )}
        <Field label="Side" value={same(nodes, (n) => n.side ?? '')} list={sides} onCommit={(t) => set({ side: t.slice(0, 12) || undefined })} />
        <Choice
          label="Lineup"
          value={lineup}
          options={[['', 'None'], ...doc.assemblies.map((a) => [a.id, a.tag ?? a.id] as const), ['+', 'New lineup']]}
          onPick={(v) => onChange(v === '+' ? edit.newLineup(doc, ids).doc : edit.setLineup(doc, ids, v || null))}
        />
        {asm && (
          <>
            <Field label="Lineup tag" value={asm.tag ?? asm.id} onCommit={(t) => onChange(edit.patchLineup(doc, asm.id, { tag: t.slice(0, 64) || undefined }))} />
            <Choice
              label="Lineup type"
              value={asm.kind}
              options={ASSEMBLY_KINDS.map((k) => [k, ASSEMBLY_NAMES[k]] as const)}
              onPick={(kind) => onChange(edit.patchLineup(doc, asm.id, { kind }))}
            />
          </>
        )}
      </div>
      {one?.source?.text && <p className="ols-read">Read on the page: {one.source.text}</p>}
      {one ? (
        <Wires doc={doc} model={model} id={one.id} onChange={onChange} onSay={onSay} onSelect={onSelect} />
      ) : (
        <div className="ols-row">
          <button type="button" className="ols-btn" onClick={() => onChange(edit.lineUp(doc, ids, 'y'))}>
            Put in a row
          </button>
          <button type="button" className="ols-btn" onClick={() => onChange(edit.lineUp(doc, ids, 'x'))}>
            Put in a column
          </button>
        </div>
      )}
    </section>
  );
}

function Wires({ doc, model, id, onChange, onSay, onSelect }: Pick<InspectorProps, 'doc' | 'model' | 'onChange' | 'onSay' | 'onSelect'> & { id: string }) {
  const [to, setTo] = useState('');
  const [way, setWay] = useState<'out' | 'in'>('out');
  const tag = (x: string) => model.nodes.get(x)!.tag;
  const rows = [...model.incoming.get(id)!.map((e) => ({ e, other: e.from, word: 'Fed from' })), ...model.outgoing.get(id)!.map((e) => ({ e, other: e.to, word: 'Feeds' }))];
  const others = [...model.nodes.values()]
    .filter((n) => n.node.id !== id && !rows.some((r) => r.other === n.node.id))
    .sort((a, b) => a.tag.localeCompare(b.tag, 'en', { numeric: true }));
  // what was chosen for another item may be no choice here
  const chosen = others.some((n) => n.node.id === to) ? to : '';
  return (
    <>
      <h4>Connections</h4>
      {rows.length === 0 && <p>Not connected to anything.</p>}
      <ul className="ols-wires">
        {rows.map(({ e, other, word }) => (
          <li key={e.id}>
            <button type="button" className="ols-link" onClick={() => onSelect([], e.id)}>
              {word} {tag(other)}
              {e.port && word === 'Fed from' ? `, ${edit.PORT_NAMES[e.port].toLowerCase()}` : ''}
            </button>
            <button type="button" className="ols-btn" onClick={() => onChange(edit.removeItems(doc, new Set(), e.id))} aria-label={`Remove the connection to ${tag(other)}`}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="ols-row ols-join">
        <select aria-label="Direction of the new connection" value={way} onChange={(e) => setWay(e.target.value as 'out' | 'in')}>
          <option value="out">Feeds</option>
          <option value="in">Fed from</option>
        </select>
        <select aria-label="Item to connect to" value={chosen} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose</option>
          {others.map((n) => (
            <option key={n.node.id} value={n.node.id}>
              {n.tag}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="ols-btn"
          disabled={!chosen}
          onClick={() => {
            const r = way === 'out' ? edit.connect(doc, id, chosen) : edit.connect(doc, chosen, id);
            if (r.ok) {
              setTo('');
              onChange(r.doc);
            } else onSay(r.reason);
          }}
        >
          Connect
        </button>
      </div>
    </>
  );
}

function EdgeFields({ doc, model, edge: e, onChange, onSay, onSelect }: InspectorProps & { edge: OneLineEdge }) {
  const ports = edit.portsOf(model.nodes.get(e.to)!.node.type);
  const tag = (x: string) => model.nodes.get(x)!.tag;
  return (
    <section className="ols-section" aria-label="Selected connection">
      <h3>
        Connection from {tag(e.from)} to {tag(e.to)}
      </h3>
      <div className="ols-fields">
        {ports.length > 0 && (
          <Choice<PortName | ''>
            label="Input"
            value={e.port ?? ''}
            options={[['', 'Not given'], ...ports.map((p) => [p, edit.PORT_NAMES[p]] as const)]}
            onPick={(p) => onChange(edit.patchEdge(doc, e.id, { port: p || undefined }))}
          />
        )}
        <Choice
          label="Made of"
          value={e.kind ?? ''}
          options={[
            ['', 'Not given'],
            ['cable', 'Cable'],
            ['busway', 'Busway'],
            ['bus', 'Bus'],
          ]}
          onPick={(k) => onChange(edit.patchEdge(doc, e.id, { kind: k || undefined }))}
        />
        <Field label="Conductors" value={e.conductors ?? ''} onCommit={(t) => onChange(edit.patchEdge(doc, e.id, { conductors: t.slice(0, 200) || undefined }))} />
      </div>
      <div className="ols-row">
        <button
          type="button"
          className="ols-btn"
          onClick={() => {
            const r = edit.turnEdge(doc, e.id);
            if (r.ok) onChange(r.doc);
            else onSay(r.reason);
          }}
        >
          Swap supply and load
        </button>
        <Small onClick={() => onSelect([e.from])}>Go to {tag(e.from)}</Small>
        <Small onClick={() => onSelect([e.to])}>Go to {tag(e.to)}</Small>
      </div>
    </section>
  );
}
const Small = ({ onClick, children }: { onClick(): void; children: ReactNode }) => (
  <button type="button" className="ols-btn" onClick={onClick}>
    {children}
  </button>
);
