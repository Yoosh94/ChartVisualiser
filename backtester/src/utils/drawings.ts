// What a backtest's drawings are, and which of them may be seen. They are saved by backtestStore.ts.

import type { BacktestDrawings } from '../types';

export const NO_DRAWINGS: BacktestDrawings = { boxes: [], lines: [], rays: [], fibs: [] };

/** Only the drawings, out of the store or a saved document. */
export function drawingsIn(from: Partial<BacktestDrawings> | null | undefined): BacktestDrawings {
  return { boxes: from?.boxes ?? [], lines: from?.lines ?? [], rays: from?.rays ?? [], fibs: from?.fibs ?? [] };
}

/** The drawings that replay has reached. The others give away later prices, so they must not be seen
 *  anywhere. A drawing can be made from right to left, so either end can be its earliest point. */
export function reached<T extends { startTime: number; endTime: number }>(drawings: T[], replayTime: number): T[] {
  return drawings.filter(d => Math.min(d.startTime, d.endTime) <= replayTime);
}

const count = ({ boxes, lines, rays, fibs }: BacktestDrawings) => boxes.length + lines.length + rays.length + fibs.length;

/** How many drawings there are, and how many of them replay has not reached. */
export function countDrawings(drawings: BacktestDrawings, replayTime: number): { all: number; hidden: number } {
  const all = count(drawings);
  const { boxes, lines, rays, fibs } = drawings;
  const shown = count({
    boxes: reached(boxes, replayTime), lines: reached(lines, replayTime), rays: reached(rays, replayTime), fibs: reached(fibs, replayTime),
  });
  return { all, hidden: all - shown };
}

/** What to ask before all drawings are deleted. */
export function clearAllQuestion({ all, hidden }: { all: number; hidden: number }): string {
  const what = all === 1 ? 'the 1 drawing' : `all ${all} drawings`;
  const unseen = hidden > 0 ? `, including ${hidden} hidden because replay has not reached ${hidden === 1 ? 'it' : 'them'}` : '';
  return `Delete ${what} in this backtest${unseen}?`;
}
