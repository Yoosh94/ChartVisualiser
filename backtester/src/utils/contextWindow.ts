import type { Candle, SplitViewConfig, Timeframe } from '../types';
import { candleSpan, TIMEFRAME_SECONDS } from './aggregation';
import { lowerBoundByTime } from './reveal';
import { toZoneTime } from './timezone';

// ~1-min bars in a CFD trading day (~22h including the daily break). Used to convert a number of
// trading days into a bar count for a given timeframe.
export const CTX_BARS_PER_DAY = 1320;

// Upper bound on days of context a single timeframe may load (memory guard). Higher timeframes can
// reasonably ask for months; 1-min raw for ~a year is ~330k bars, which the app already handles.
export const MAX_CONTEXT_DAYS = 250;

// How many trading days of history to load AND show per timeframe. Higher timeframes default to
// more days so each shows a useful span (15m ≈ 2 weeks, 1m ≈ 2 days). Fully configurable in the
// Settings modal and persisted per browser.
export const DEFAULT_CONTEXT_DAYS: Record<Timeframe, number> = {
  '1m': 2,
  '2m': 3,
  '3m': 4,
  '5m': 5,
  '15m': 10,
  '30m': 20,
  '1h': 30,
  '4h': 60,
  '1d': 120,
  // A weekly chart needs the most history: the full cap, ~a year (~50 weekly bars).
  '1w': MAX_CONTEXT_DAYS,
};

/**
 * The last `days` trading days of sorted `candles`, a day being a calendar day in the display
 * zone — the same boundaries the store slices the context window on. Returns `candles` itself
 * when it holds no more than that.
 */
export function lastTradingDays<T extends { time: number }>(candles: T[], days: number, ianaZone: string): T[] {
  let seen = 0;
  let day = NaN;
  for (let i = candles.length - 1; i >= 0; i--) {
    const d = Math.floor(toZoneTime(candles[i].time, ianaZone) / 86400);
    if (d !== day) {
      if (++seen > days) return candles.slice(i + 1);
      day = d;
    }
  }
  return candles;
}

/**
 * History starts at midnight in the display zone, which can be partway through a 4h or daily candle.
 * Adds the earlier minutes of that first candle from `allCandles`, so it is not drawn from part of
 * its prices.
 */
export function completeFirstCandle(context: Candle[], allCandles: Candle[], tf: Timeframe, dayStartHour: number): Candle[] {
  if (context.length === 0) return context;
  const first = context[0].time;
  const from = lowerBoundByTime(allCandles, candleSpan(first, TIMEFRAME_SECONDS[tf], dayStartHour).start);
  const to = lowerBoundByTime(allCandles, first);
  return from < to ? [...allCandles.slice(from, to), ...context] : context;
}

/** Timeframes on screen in split view: left and right, plus the stacked chart in 3-pane mode. */
export function splitViewTimeframes(split: SplitViewConfig): Timeframe[] {
  return split.panes === 3
    ? [split.leftTimeframe, split.rightTimeframe, split.stackedTimeframe]
    : [split.leftTimeframe, split.rightTimeframe];
}

export function clampContextDays(days: number): number {
  if (!isFinite(days)) return 1;
  return Math.max(1, Math.min(MAX_CONTEXT_DAYS, Math.round(days)));
}

// Number of `tf` bars that span `days` trading days — used to size a chart's initial viewport.
export function barsForDays(days: number, tf: Timeframe): number {
  const tfMin = TIMEFRAME_SECONDS[tf] / 60;
  return Math.max(1, Math.ceil((days * CTX_BARS_PER_DAY) / tfMin));
}

// Merge a persisted (possibly partial / stale) map with defaults, so newly-added timeframes always
// get a value and out-of-range persisted values are clamped.
export function mergeContextDays(
  saved: Partial<Record<Timeframe, number>> | null | undefined,
): Record<Timeframe, number> {
  const out = { ...DEFAULT_CONTEXT_DAYS };
  if (saved) {
    for (const k of Object.keys(out) as Timeframe[]) {
      const v = saved[k];
      if (typeof v === 'number' && isFinite(v)) out[k] = clampContextDays(v);
    }
  }
  return out;
}
