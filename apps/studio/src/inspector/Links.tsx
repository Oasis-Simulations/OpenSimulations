import { PORTS, type Model } from '@openline3d/core';
import { useNode, useSession } from '@openline3d/session';
import { select } from '../app/actions';
import { useStudio } from '../app/studio';
import { markOf, PORT_WORDS } from '../plant/words';
import { ToneMark } from '../ui/Marks';

/** A tag that takes both panes to its item. */
export function ItemLink({ id, text, note }: { id: string; text?: string; note?: string }) {
  const studio = useStudio();
  const v = useNode(id);
  const g = useSession((s) => s.groups[id]);
  const tone = v ? markOf(v) : g?.tone;
  const { model } = studio.session.getState();
  const label = text ?? v?.tag ?? model.assemblies.get(id)?.tag ?? id;
  return (
    <button type="button" className="item-link" onClick={() => select(studio, id)}>
      {tone && <ToneMark tone={tone} size={10} />}
      <span className="tag">{label}</span>
      {note && <small>{note}</small>}
    </button>
  );
}

export interface End {
  id: string;
  port?: string;
  text?: string;
}
export function neighbours(model: Model, id: string): { from: End[]; to: End[] } {
  const port = (p?: string) => (p ? PORT_WORDS[p] : undefined);
  // normal before emergency, input before bypass, as the schema lists them
  const rank = (p?: string) => (PORTS as readonly string[]).indexOf(p ?? '');
  return {
    from: [...(model.incoming.get(id) ?? [])].sort((a, b) => rank(a.port) - rank(b.port)).map((e) => ({ id: e.from, port: port(e.port), text: e.conductors })),
    to: (model.outgoing.get(id) ?? []).map((e) => ({ id: e.to, port: port(e.port), text: e.conductors })),
  };
}

export function Ends({ title, ends, none }: { title: string; ends: readonly End[]; none: string }) {
  return (
    <div className="ends">
      <h3>{title}</h3>
      {ends.length ? (
        <ul>
          {ends.map((e, i) => (
            <li key={`${e.id}${i}`}>
              <ItemLink id={e.id} note={[e.port, e.text].filter(Boolean).join(', ') || undefined} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet">{none}</p>
      )}
    </div>
  );
}
