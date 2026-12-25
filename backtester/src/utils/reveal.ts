import type { Candle } from '../types';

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
