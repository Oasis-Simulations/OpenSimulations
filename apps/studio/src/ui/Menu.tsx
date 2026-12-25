import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export type MenuEntry =
  | { kind?: 'item'; text: string; note?: string; key?: string; disabled?: boolean; onPick(): void }
  | { kind: 'check'; text: string; note?: string; checked: boolean; onPick(): void }
  | { kind: 'radio'; text: string; note?: string; checked: boolean; disabled?: boolean; onPick(): void }
  | { kind: 'heading'; text: string }
  | { kind: 'rule' };

/** A button that opens a list of commands. Arrow keys, Home, End, first letters and Esc work. */
export function Menu({
  label,
  name,
  icon,
  entries,
  align = 'left',
  className = '',
}: {
  label: ReactNode;
  name?: string;
  icon?: IconName;
  entries: readonly MenuEntry[];
  align?: 'left' | 'right';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const id = useId();
  const items = () => [...(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return setShift(0);
    const r = panel.current!.getBoundingClientRect();
    if (r.right > innerWidth - 4) setShift(innerWidth - 4 - r.right);
    else if (r.left < 4) setShift(4 - r.left);
    items()[0]?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open) return;
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'Tab') return setOpen(false);
    else if (e.key.length === 1 && /\w/.test(e.key)) {
      const next = [...all.slice(at + 1), ...all.slice(0, at + 1)].find((b) => b.dataset.text?.toLowerCase().startsWith(e.key.toLowerCase()));
      if (!next) return;
      next.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className={`menu ${className}`} ref={root} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        className="btn btn-plain"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={name}
        title={name}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon && <Icon name={icon} />}
        {label}
        <Icon name="down" />
      </button>
      {open && (
        <div
          className={`menu-panel menu-${align}`}
          id={id}
          role="menu"
          aria-label={name ?? (typeof label === 'string' ? label : undefined)}
          ref={panel}
          style={shift ? { transform: `translateX(${shift}px)` } : undefined}
        >
          {entries.map((e, i) => {
            if (e.kind === 'rule') return <hr key={i} />;
            if (e.kind === 'heading')
              return (
                <p key={i} className="menu-heading">
                  {e.text}
                </p>
              );
            const mark = e.kind === 'check' || e.kind === 'radio';
            return (
              <button
                key={i}
                type="button"
                role={e.kind === 'check' ? 'menuitemcheckbox' : e.kind === 'radio' ? 'menuitemradio' : 'menuitem'}
                aria-checked={mark ? e.checked : undefined}
                disabled={e.kind !== 'check' && e.disabled}
                data-text={e.text}
                tabIndex={-1}
                onClick={() => {
                  // a box stays open so several can be set in one go
                  if (e.kind !== 'check') close();
                  e.onPick();
                }}
              >
                <span className="menu-mark">{mark && e.checked && <Icon name="check" />}</span>
                <span className="menu-text">
                  {e.text}
                  {e.note && <small>{e.note}</small>}
                </span>
                {!mark && e.key && <kbd>{e.key}</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
