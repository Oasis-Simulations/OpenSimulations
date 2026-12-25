import { useSyncExternalStore } from 'react';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const m = matchMedia(query);
      m.addEventListener('change', changed);
      return () => m.removeEventListener('change', changed);
    },
    () => matchMedia(query).matches,
  );
}
export const useNarrow = () => useMedia('(max-width: 760px)');
/** Too narrow for the item and the lists side by side: they become tabs of one panel. */
export const useSnug = () => useMedia('(max-width: 1100px)');

const onResize = (changed: () => void) => {
  addEventListener('resize', changed);
  return () => removeEventListener('resize', changed);
};
/** Width of the window over its height, in steps, so that a resize does not redraw at every pixel. */
export const useAspect = () => useSyncExternalStore(onResize, () => Math.round((innerWidth / Math.max(1, innerHeight)) * 20) / 20);
export const useWindowHeight = () => useSyncExternalStore(onResize, () => innerHeight);
