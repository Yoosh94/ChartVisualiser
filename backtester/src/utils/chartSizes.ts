// How big each chart is when several are open: the sizes the user drags the lines between them to.
// A size is kept as a share of its room, so that it follows the window.

import type { ChartShares, SplitViewConfig } from '../types';

/** The smallest a drag makes a chart, in pixels. */
export const SMALLEST_CHART = { width: 270, height: 180 } as const;
/** The thickness of the line between two charts. */
export const LINE = 4;

/** The layouts that each keep their own sizes: two charts, or three with one side stacked. */
export type LayoutKey = '2' | '3-left' | '3-right';

export const layoutKey = (split: SplitViewConfig): LayoutKey =>
  (split.panes === 2 ? '2' : `3-${split.stackedSide}`);

export const sharesFor = (split: SplitViewConfig): ChartShares =>
  split.sizes?.[layoutKey(split)] ?? { columns: 0.5, rows: 0.5 };

/** `size` held so that neither it nor the rest of `room` is below the smallest, or half when both cannot be. */
const within = (size: number, room: number, smallest: number) =>
  (room < 2 * smallest ? room / 2 : Math.min(Math.max(size, smallest), room - smallest));

/** The pixels for the first of two charts that have `room` between them and `share` of it dragged for it. */
export const firstSize = (share: number, room: number, smallest: number): number =>
  within(share * room, room, smallest);

/** The share to keep when the line is dragged to `at` pixels from the start of the room.
 *  Null when there is too little room to size anything, so that the share from before is kept. */
export const draggedShare = (at: number, room: number, smallest: number): number | null =>
  (room < 2 * smallest ? null : within(at, room, smallest) / room);
