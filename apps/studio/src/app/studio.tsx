/** Everything a component may need, made once for the page. */
import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { OneLine } from '@openline3d/core';
import { createSession, type Session } from '@openline3d/session';
import { createFeed, type Feed, type FeedState } from '../feed/store';
import { ownList } from '../doc/storage';
import { createUi, type Ui, type UiState } from './ui';

export interface Studio {
  session: Session;
  ui: Ui;
  feed: Feed;
  /** inside another page: fewer controls, nothing is stored */
  embed: boolean;
}

export function createStudio(doc: OneLine, embed: boolean, ui?: Partial<UiState>): Studio {
  const session = createSession(doc);
  const store = createUi({ ...(embed ? {} : { own: ownList() }), ...ui });
  // the picture under a drawing is a blob address, which holds its memory until it is given back
  store.subscribe((s, before) => {
    const old = before.importing?.result?.underlay?.url;
    if (old?.startsWith('blob:') && old !== s.importing?.result?.underlay?.url) URL.revokeObjectURL(old);
  });
  return { session, ui: store, feed: createFeed(session), embed };
}

const Ctx = createContext<Studio | null>(null);
export const StudioProvider = Ctx.Provider;
export function useStudio(): Studio {
  const s = useContext(Ctx);
  if (!s) throw new Error('No studio here');
  return s;
}
export function useUi<T>(pick: (s: UiState) => T): T {
  return useStore(useStudio().ui, pick);
}
export function useFeed<T>(pick: (s: FeedState) => T): T {
  return useStore(useStudio().feed.store, pick);
}
