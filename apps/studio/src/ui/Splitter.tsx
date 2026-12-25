import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * A divider to drag, or to move with the arrow keys. An `x` divider holds the width of what is left
 * of it, in percent. A `y` divider holds the height of what is below it, in pixels.
 */
export function Splitter({
  label,
  axis,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  axis: 'x' | 'y';
  value: number;
  min: number;
  max: number;
  /** null: back to the standard size */
  onChange(v: number | null): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (v: number) => onChange(Math.round(Math.min(max, Math.max(min, v)) * 10) / 10);
  const move = (e: PointerEvent) => {
    if (!ref.current!.hasPointerCapture(e.pointerId)) return;
    const r = ref.current!.parentElement!.getBoundingClientRect();
    set(axis === 'x' ? ((e.clientX - r.left) / r.width) * 100 : r.bottom - e.clientY);
  };
  const key = (e: KeyboardEvent) => {
    const [less, more] = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowDown', 'ArrowUp'];
    const step = (axis === 'x' ? 2 : 12) * (e.shiftKey ? 5 : 1);
    if (e.key === less) set(value - step);
    else if (e.key === more) set(value + step);
    else if (e.key === 'Home') set(min);
    else if (e.key === 'End') set(max);
    else if (e.key === 'Enter') onChange(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      ref={ref}
      className={`splitter splitter-${axis}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      title="Drag, or use the arrow keys. Double click for the standard size."
      onPointerDown={(e) => {
        ref.current!.setPointerCapture(e.pointerId);
        e.preventDefault();
        ref.current!.focus();
      }}
      onPointerMove={move}
      onDoubleClick={() => onChange(null)}
      onKeyDown={key}
    />
  );
}
