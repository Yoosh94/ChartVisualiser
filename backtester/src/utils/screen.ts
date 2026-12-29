// Which layout the window gets.

import { useSyncExternalStore } from 'react';

/** A narrow window, or a phone held sideways. The width keeps out a tablet whose keyboard has left it short. */
export const PHONE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 499px) and (max-width: 959px)';

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null);

export const isPhoneLayout = (): boolean => query()?.matches ?? false;

export function usePhoneLayout(): boolean {
  return useSyncExternalStore(
    changed => {
      const list = query();
      list?.addEventListener('change', changed);
      return () => list?.removeEventListener('change', changed);
    },
    isPhoneLayout,
  );
}

/** Whether the screen is worked with a finger. */
export const coarsePointer = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** How far each side of a price level it can be grabbed: more for a finger than for a mouse. */
export const grabReach = (): number => (coarsePointer() ? 12 : 4);

/** How wide the tab is that a finger grabs a level by, at the right of its line. The rest of the line is
 *  left to the chart, to be panned. */
export const TAB_WIDTH = 64;
