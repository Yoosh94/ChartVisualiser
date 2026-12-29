// Which layout the window gets.

import { useSyncExternalStore } from 'react';

/** A narrow window, or a phone held sideways. */
export const PHONE_QUERY = '(max-width: 767px), (pointer: coarse) and (max-height: 499px)';

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null);

export function usePhoneLayout(): boolean {
  return useSyncExternalStore(
    changed => {
      const list = query();
      list?.addEventListener('change', changed);
      return () => list?.removeEventListener('change', changed);
    },
    () => query()?.matches ?? false,
  );
}

/** How far each side of a price level it can be grabbed: more for a finger than for a mouse. */
export const grabReach = (): number =>
  (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches ? 12 : 4);
