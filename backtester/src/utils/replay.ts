// Replay position. One replay time, in UTC, decides what every chart shows: a one-minute candle is
// visible once its minute has ended.

import type { Candle } from '../types';
import { lowerBoundByTime } from './reveal';
import type { TimeSpan } from './tradingDay';

const MINUTE = 60;

/** Thinly traded minutes can be missing from the data (up to 17 in a row for EURUSD in 2024). A gap
 *  this long is a market break instead: gold's daily break is an hour. */
const BREAK_SECONDS = 30 * MINUTE;

/** The replay time once this one-minute candle is shown. */
export function candleEnd(candle: Candle): number {
  return candle.time + MINUTE;
}

/** How many of the sorted one-minute `candles` have ended by `replayTime`. */
export function countEnded(candles: Candle[], replayTime: number): number {
  return lowerBoundByTime(candles, replayTime - MINUTE + 1);
}

/** The last candle shown at `replayTime`, on whatever day it was. Its close is the current price. */
export function lastEnded(candles: Candle[], replayTime: number): Candle | undefined {
  return candles[countEnded(candles, replayTime) - 1];
}

/** The first candle that ends at or after `time`. */
export function firstEndingFrom(candles: Candle[], time: number): Candle | undefined {
  return candles[lowerBoundByTime(candles, time - MINUTE)];
}

/**
 * Where a skip to `time` puts the replay time: at `time`, or in a market break at the end of the next
 * minute that has a price. If only the odd minute before `time` is missing, it stops at the last
 * price before `time` rather than showing one after it. Null when no price is left.
 */
export function skipTarget(candles: Candle[], replayTime: number, time: number): number | null {
  const next = firstEndingFrom(candles, time);
  if (!next) return null;
  const previous = candles[lowerBoundByTime(candles, next.time) - 1];
  const oddMinuteMissing = candleEnd(next) > time && previous !== undefined
    && candleEnd(previous) > replayTime && next.time - previous.time < BREAK_SECONDS;
  return candleEnd(oddMinuteMissing ? previous : next);
}

/**
 * Where going back one step puts the replay time: the last close before it of a candle cut by
 * `spanOf`. Minutes that `isShown` rejects don't count, as when stepping forward. Null when no
 * earlier price is left.
 */
export function previousClose(
  candles: Candle[],
  replayTime: number,
  spanOf: (time: number) => TimeSpan,
  isShown: (candle: Candle) => boolean,
): number | null {
  const lastShownBefore = (time: number): Candle | undefined => {
    let i = countEnded(candles, time) - 1;
    while (i >= 0 && !isShown(candles[i])) i--;
    return candles[i];
  };
  const last = lastShownBefore(replayTime);
  if (!last) return null;
  const { start, end } = spanOf(last.time);
  // Replay can be past the last close already, when only hidden minutes follow it.
  if (end < replayTime) return candleEnd(last);
  const previous = lastShownBefore(start);
  return previous ? candleEnd(previous) : null;
}
