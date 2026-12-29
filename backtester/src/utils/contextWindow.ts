import type { Candle, SplitViewConfig, Timeframe } from '../types';
import { candleSpan, TIMEFRAME_SECONDS } from './aggregation';
import type { ChartAxis } from './chartAxis';
import { lowerBoundByTime } from './reveal';
import { toZoneTime } from './timezone';
import { tradingDaySpan } from './tradingDay';

// ~1-min bars in a CFD trading day (~22h including the daily break). Used to convert a number of
// trading days into a bar count for a given timeframe.
export const CTX_BARS_PER_DAY = 1320;

// Upper bound on days of context a single timeframe may load (memory guard). Higher timeframes can
// reasonably ask for months; 1-min raw for ~a year is ~330k bars, which the app already handles.
export const MAX_CONTEXT_DAYS = 250;

// How many trading days of history to load per timeframe. Higher timeframes default to more days.
// Charts up to 1h open on two of them (zoomRange); larger ones open on all. Fully configurable in
// the Settings modal and persisted per browser.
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

// About how many `tf` bars span `days` trading days.
export function barsForDays(days: number, tf: Timeframe): number {
  const tfMin = TIMEFRAME_SECONDS[tf] / 60;
  return Math.max(1, Math.ceil((days * CTX_BARS_PER_DAY) / tfMin));
}

/**
 * What a chart is zoomed to when it opens, changes timeframe or starts a new day, as candle indexes.
 * Up to 1h it runs from the start of the trading day before the newest candle's, or from the first
 * candle when there is none. Larger timeframes show their `days` of context.
 */
export function zoomRange(
  candles: readonly { time: number }[], tf: Timeframe, days: number, axis: ChartAxis, dayStartHour: number,
): { from: number; to: number } {
  const to = candles.length + 2;
  if (TIMEFRAME_SECONDS[tf] > 3600) {
    return { from: Math.max(0, candles.length - barsForDays(days, tf)) - 1, to };
  }
  const firstOfDay = (i: number) =>
    lowerBoundByTime(candles, axis.toAxis(tradingDaySpan(axis.toUtc(candles[i].time), dayStartHour).start));
  const today = candles.length ? firstOfDay(candles.length - 1) : 0;
  const start = today > 0 ? firstOfDay(today - 1) : 0;
  // Candles sit on whole indexes: half a candle before the first one shows all of it and no more.
  return { from: start - 0.5, to };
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
