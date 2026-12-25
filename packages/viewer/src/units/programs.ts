/**
 * Waits for the graphics card to finish its programs. three's own compileAsync looks for the program
 * of each material on a timer and throws there when the material is gone, which happens whenever a
 * visitor opens another drawing while the first one is still being prepared.
 */
interface Program {
  isReady(): boolean;
}

/** Calls `done` once every program is there. A material without a program was thrown away: nobody waits for it. Returns a function that stops the wait. */
export function whenReady<M>(materials: Iterable<M>, programOf: (material: M) => Program | undefined, done: () => void, every = 10): () => void {
  const open = new Set(materials);
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    for (const m of open) if (programOf(m)?.isReady() ?? true) open.delete(m);
    if (open.size) timer = setTimeout(look, every);
    else done();
  };
  timer = setTimeout(look, every);
  return () => clearTimeout(timer);
}
