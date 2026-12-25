import type { Candle } from '../types';
import { candleSpan } from './aggregation';

/**
 * First index whose candle.time >= t (lower bound), via binary search.
 * Lets day-window slicing be O(log n) + O(k) instead of an O(n) full-array filter.
 */
export function lowerBoundByTime(candles: Candle[], t: number): number {
  let lo = 0, hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * New revealed-count for one "Next" step over 1-minute `dayCandles`: advance to the close of the
 * `stepSec` candle that the next unseen minute belongs to. The boundaries are the chart's own
 * (candleSpan), so a 15m step from 09:10 stops after 09:14, and a 4h step stops with the 4h candle.
 *
 * It counts from the next minute that has a price, not the next minute on the clock, so it steps
 * cleanly over breaks and always advances.
 */
export function nextRevealCount(
  dayCandles: Candle[],
  revealedCount: number,
  stepSec: number,
  dayStartHour: number,
): number {
  if (revealedCount >= dayCandles.length) return dayCandles.length;
  const { end } = candleSpan(dayCandles[revealedCount].time, stepSec, dayStartHour);
  return lowerBoundByTime(dayCandles, end);
}

/**
 * Does the `stepSec` candle holding the last revealed minute still have minutes to come? A 4h candle
 * can run past midnight in the chart's zone, where the day being replayed ends before the candle.
 */
export function candleContinues(
  allCandles: Candle[],
  lastRevealedTime: number,
  stepSec: number,
  dayStartHour: number,
): boolean {
  const next = allCandles[lowerBoundByTime(allCandles, lastRevealedTime + 1)];
  return next !== undefined && next.time < candleSpan(lastRevealedTime, stepSec, dayStartHour).end;
}
