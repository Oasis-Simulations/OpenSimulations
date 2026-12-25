import { useId, useMemo, useRef, useState } from 'react';
import { ASSEMBLY_NAMES, TYPE_NAMES } from '@openline3d/core';
import { useSession } from '@openline3d/session';
import { doubleTags, wayTo } from '../doc/remarks';
import { Icon } from '../ui/Icon';
import { ToneMark } from '../ui/Marks';
import { select } from './actions';
import { useStudio } from './studio';
import { markOf } from '../plant/words';

const LISTED = 8;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Type a tag, press Enter, and both panes go there. */
export function Find() {
  const studio = useStudio();
  const model = useSession((s) => s.model);
  const views = useSession((s) => s.views);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const groups = useSession((s) => s.groups);
  const all = useMemo(() => {
    const twins = new Set(doubleTags(model).map((t) => t.tag));
    return [
      // a bus often has the tag of its lineup, and the lineup is what people look for
      ...[...model.assemblies.values()].map((a) => ({ id: a.id, tag: a.tag, what: a.name !== a.tag ? a.name : ASSEMBLY_NAMES[a.kind] })),
      ...[...model.nodes.values()].map((n) => ({
        id: n.node.id,
        tag: n.tag,
        // eight equal lines help nobody: say where each one is
        what: twins.has(n.tag) ? wayTo(model, n.node.id) || (n.node.name ?? TYPE_NAMES[n.node.type]) : (n.node.name ?? TYPE_NAMES[n.node.type]),
      })),
    ];
  }, [model]);
  const found = useMemo(() => {
    const q = squash(text);
    if (!q) return [];
    const score = (x: (typeof all)[number]) => {
      const t = squash(x.tag);
      return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : squash(x.what).includes(q) ? 3 : 9;
    };
    return all
      .map((x) => ({ x, s: score(x) }))
      .filter((h) => h.s < 9)
      .sort((a, b) => a.s - b.s || a.x.tag.length - b.x.tag.length)
      .map((h) => h.x);
  }, [text, all]);
  const hits = found.slice(0, LISTED);
  const go = (i: number) => {
    const hit = hits[i];
    if (!hit) return;
    select(studio, hit.id);
    setText('');
    setOpen(false);
    input.current?.blur();
  };
  return (
    <div className="find">
      <Icon name="search" />
      <input
        ref={input}
        id="find-tag"
        type="text"
        role="combobox"
        placeholder="Find a tag"
        aria-label="Find a tag"
        title="Find a tag (/)"
        aria-expanded={open && hits.length > 0}
        aria-controls={id}
        aria-activedescendant={open && hits[at] ? `${id}-${at}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setAt((at + 1) % Math.max(1, hits.length));
          else if (e.key === 'ArrowUp') setAt((at - 1 + hits.length) % Math.max(1, hits.length));
          else if (e.key === 'Enter') go(at);
          else if (e.key === 'Escape') {
            setText('');
            input.current?.blur();
          } else return;
          e.preventDefault();
        }}
      />
      {open && text.trim() !== '' && (
        <ul className="find-list" id={id} role="listbox" aria-label="Matching items">
          {hits.map((h, i) => (
            <li
              key={h.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              // before the field loses the focus and closes the list
              onPointerDown={(e) => {
                e.preventDefault();
                go(i);
              }}
            >
              <ToneMark tone={views[h.id] ? markOf(views[h.id]!) : groups[h.id]!.tone} size={10} />
              <span className="tag">{h.tag}</span>
              <small>{h.what}</small>
            </li>
          ))}
          {found.length > LISTED && <li className="none">{found.length - LISTED} more. Type more of the tag, the cabinet or what it feeds.</li>}
          {hits.length === 0 && <li className="none">No tag like this in the one-line</li>}
        </ul>
      )}
    </div>
  );
}
