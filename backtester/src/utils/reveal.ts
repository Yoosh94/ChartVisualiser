import type { Candle } from '../types';
import { bucketStart } from './aggregation';

// ============================================================
// Reveal-by-timestamp helpers for dual-symbol replay.
//
// The PRIMARY (tradable futures) chart drives replay by index — `revealedCount`
// over its `dayCandles`. The REFERENCE (continuous CFD) chart is a pure function
// of a single shared time T: it shows every reference bar with time <= T. Because
// the CFD trades earlier/through-lunch, at T0 it shows its full overnight context
// while the futures is still empty, then both advance together.
//
// Invariant the dual-symbol store must preserve:
//   reference.visibleCandles === sliceUpToTime(reference.dayCandles,
//                                  primaryRevealTime(primary.dayCandles, revealedCount))
// ============================================================

/**
 * Return all candles with `time <= T` (assumes `candles` sorted ascending by time).
 * Binary search — O(log n) + slice, never a full scan.
 */
export function sliceUpToTime(candles: Candle[], T: number): Candle[] {
  if (candles.length === 0 || T === -Infinity) return [];
  let lo = 0, hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= T) lo = mid + 1;
    else hi = mid;
  }
  return lo === candles.length ? candles.slice() : candles.slice(0, lo);
}

/**
 * The shared wall-clock time T implied by the primary's revealed cursor.
 * - revealedCount <= 0  -> T = first primary bar's time (so the reference reveals
 *   its overnight/pre-open context as a single block before the futures "opens").
 * - otherwise           -> T = the last revealed primary bar's time.
 */
export function primaryRevealTime(dayCandles: Candle[], revealedCount: number): number {
  if (dayCandles.length === 0) return -Infinity;
  if (revealedCount <= 0) return dayCandles[0].time;
  return dayCandles[Math.min(revealedCount, dayCandles.length) - 1].time;
}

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
 * Count of candles with `time <= T` (upper-bound index) without materialising a slice.
 * Useful when only the count is needed.
 */
export function countUpToTime(candles: Candle[], T: number): number {
  if (candles.length === 0 || T === -Infinity) return 0;
  let lo = 0, hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= T) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * New revealed-count for one "Next" step over 1-minute `dayCandles`.
 *
 * - skip === 'auto': advance to the CLOSE of the next `tfSec` candle. Boundaries are
 *   bucketStart(time, tfSec) (raw time — same bucketing as aggregateCandles, and since JST is
 *   a whole-hour offset these line up with midnight for 1m…1h). e.g. 15m at 09:10 → 09:14 (the
 *   09:00–09:15 candle completes); 1h at 13:34 → 13:59 (the 13:00 hour completes).
 * - skip === N (minutes): advance the cursor by exactly N minutes; aggregated candles close /
 *   open naturally as boundaries are crossed (e.g. 15m at 14:14 with skip 3 → 14:17, so the
 *   14:00 candle closes at 14:15 and a fresh candle forms with 14:15–14:17).
 *
 * Always advances at least one bar so data gaps (the daily maintenance break) never stall it.
 */
export function nextRevealCount(
  dayCandles: Candle[],
  revealedCount: number,
  skip: 'auto' | number,
  tfSec: number,
): number {
  const n = dayCandles.length;
  if (n === 0) return 0;
  if (revealedCount >= n) return n;
  const lastRaw = revealedCount > 0 ? dayCandles[revealedCount - 1].time : dayCandles[0].time - 60;
  let targetRaw: number;
  if (skip === 'auto') {
    const step = tfSec > 0 ? tfSec : 60;
    const nextBoundary = bucketStart(lastRaw + 60, step) + step;
    targetRaw = nextBoundary - 60;   // last 1-min bar before the boundary = the candle's close
  } else {
    targetRaw = lastRaw + skip * 60;
  }
  let count = countUpToTime(dayCandles, targetRaw);
  if (count <= revealedCount) count = revealedCount + 1;   // never stall (jumps data gaps)
  return Math.min(count, n);
}
