import { useEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';

/** A modal window. The browser's own dialog keeps the focus inside and gives it back. */
export function Dialog({ title, onClose, children, footer, wide }: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog${wide ? ' dialog-wide' : ''}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        // a press on the backdrop lands on the dialog element itself
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <IconButton icon="close" name="Close" onClick={onClose} />
        </header>
        <div className="dialog-main">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}
