import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Dialog({ title, children, close, wide = false }: {
  title: string;
  children: ReactNode;
  close(): void;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>('input[type=search]')?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={wide ? 'dialog review' : 'dialog'}
      aria-labelledby={heading}
      ref={dialog}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => {
        if (wide || e.target !== e.currentTarget) return;
        const { left, top, right, bottom } = e.currentTarget.getBoundingClientRect();
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close();
      }}
    >
      <header className="dialog-head">
        <h2 id={heading}>{title}</h2>
        <button className="tool square" title="Close" aria-label="Close" onClick={close}><X /></button>
      </header>
      {children}
    </dialog>
  );
}
