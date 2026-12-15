import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Session, SessionState } from './session';
import type { EdgeView, NodeView } from './view';

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ session, children }: { session: Session; children: ReactNode }) {
  return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
}
export function useSessionStore(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('Wrap this in <SessionProvider session={...}>');
  return s;
}
/**
 * Subscribe to one value. Return a primitive or an object with a stable identity (a view, the
 * model, the document). A new object on every call would render forever.
 */
export function useSession<T>(pick: (s: SessionState) => T): T {
  return useStore(useSessionStore(), pick);
}
export function useNode(id: string | null | undefined): NodeView | undefined {
  return useSession((s) => (id ? s.views[id] : undefined));
}
export function useEdge(id: string): EdgeView | undefined {
  return useSession((s) => s.edges[id]);
}
