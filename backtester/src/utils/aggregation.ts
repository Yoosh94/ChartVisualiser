import type { Candle, Timeframe } from '../types';

/** Supported timeframes */
export const TIMEFRAMES = ['1m', '2m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'] as const;

/** Timeframe length in seconds (single source of truth for aggregation + reveal stepping). */
export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60, '2m': 120, '3m': 180, '5m': 300, '15m': 900,
  '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800,
};

const WEEK_SECONDS = 604800;
// Weeks are cut at Sunday 12:00 UTC, when every instrument here is shut: FX, gold and the index
// CFDs reopen Sunday evening UTC, US equities on Monday, and Friday's post-market is over by
// Saturday 01:00 UTC. So a trading week never straddles the cut, whatever the display timezone.
// (The Unix epoch was a Thursday, so a plain floor(t / week) would cut weeks on Thursdays.)
const WEEK_ANCHOR = 3.5 * 86400;   // 1970-01-04 12:00 UTC, the first Sunday noon

/** Index of the trading week a timestamp falls in — consecutive weeks get consecutive integers. */
export function tradingWeekIndex(timeSec: number): number {
  return Math.floor((timeSec - WEEK_ANCHOR) / WEEK_SECONDS);
}

/** Start of the `intervalSec` bucket a timestamp falls in; weekly buckets start at the Sunday-noon cut. */
export function bucketStart(timeSec: number, intervalSec: number): number {
  if (intervalSec === WEEK_SECONDS) return tradingWeekIndex(timeSec) * WEEK_SECONDS + WEEK_ANCHOR;
  return Math.floor(timeSec / intervalSec) * intervalSec;
}

/** Aggregate 1-minute candle data into a larger timeframe */
export function aggregateCandles(candles: Candle[], timeframe: Timeframe): Candle[] {
  if (timeframe === '1m' || candles.length === 0) return candles;

  const interval = TIMEFRAME_SECONDS[timeframe];
  if (!interval) return candles;

  const aggregated: Candle[] = [];
  let current: Candle | null = null;

  for (const c of candles) {
    const bucketTime = bucketStart(c.time, interval);

    if (!current || current.time !== bucketTime) {
      if (current) aggregated.push(current);
      current = { time: bucketTime, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume ?? 0 };
    } else {
      current.high = Math.max(current.high, c.high);
      current.low = Math.min(current.low, c.low);
      current.close = c.close;
      current.volume = (current.volume ?? 0) + (c.volume ?? 0);
    }
  }

  if (current) aggregated.push(current);
  return aggregated;
}
