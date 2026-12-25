/** Thumb stick for walking on a touch screen. */
import { useEffect, useRef, type PointerEvent } from 'react';
import type { View } from '../view';

const R = 44;
export function Stick({ view }: { view: View }) {
  const knob = useRef<HTMLSpanElement>(null);
  const at = useRef<{ id: number; x: number; y: number } | null>(null);
  const set = (dx: number, dy: number) => {
    const l = Math.max(1, Math.hypot(dx, dy) / R);
    const [x, y] = [dx / l / R, dy / l / R];
    view.stick.right = Math.abs(x) < 0.12 ? 0 : x;
    view.stick.forward = Math.abs(y) < 0.12 ? 0 : -y;
    if (knob.current) knob.current.style.transform = `translate(${x * R}px, ${y * R}px)`;
    view.wake(300);
  };
  const end = (e: PointerEvent) => {
    if (at.current?.id !== e.pointerId) return;
    at.current = null;
    set(0, 0);
  };
  // the pad can go while a thumb is still on it, and then no event says that the thumb left
  useEffect(
    () => () => {
      at.current = null;
      view.stick.forward = view.stick.right = 0;
    },
    [view],
  );
  return (
    <div
      className="ol3d-stick"
      role="img"
      aria-label="Walk: push the stick the way you want to go"
      onPointerDown={(e) => {
        if (at.current) return;
        view.camera?.stop();
        const b = e.currentTarget.getBoundingClientRect();
        at.current = { id: e.pointerId, x: b.left + b.width / 2, y: b.top + b.height / 2 };
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e.clientX - at.current.x, e.clientY - at.current.y);
      }}
      onPointerMove={(e) => at.current?.id === e.pointerId && set(e.clientX - at.current.x, e.clientY - at.current.y)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span ref={knob} />
    </div>
  );
}
