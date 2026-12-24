// @vitest-environment node
import { extractTradingDates, getCandlesForDate } from './csvParser';
import type { Candle } from '../types';

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------

/** Create a candle at a specific UTC time. Month is 0-indexed (JS convention). */
function makeCandle(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  overrides?: Partial<Candle>,
): Candle {
  return {
    time: Date.UTC(year, month, day, hour, minute) / 1000,
    open: 100,
    high: 105,
    low: 95,
    close: 102,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

/** A set of candles spanning 3 trading days: Jan 6, Jan 7, Jan 8 2025 */
const multiDayCandles: Candle[] = [
  // Jan 6 — 3 candles
  makeCandle(2025, 0, 6, 9, 0),
  makeCandle(2025, 0, 6, 10, 0),
  makeCandle(2025, 0, 6, 15, 30),
  // Jan 7 — 2 candles
  makeCandle(2025, 0, 7, 9, 0),
  makeCandle(2025, 0, 7, 12, 0),
  // Jan 8 — 1 candle
  makeCandle(2025, 0, 8, 11, 0),
];

/** Single-day candles: Jan 6 2025 */
const singleDayCandles: Candle[] = [
  makeCandle(2025, 0, 6, 9, 0),
  makeCandle(2025, 0, 6, 10, 30),
  makeCandle(2025, 0, 6, 14, 0),
];

// ---------------------------------------------------------------------------
// extractTradingDates
// ---------------------------------------------------------------------------

describe('extractTradingDates', () => {
  it('returns an empty array when given no candles', () => {
    expect(extractTradingDates([])).toEqual([]);
  });

  it('returns a single date for candles all on the same day', () => {
    const dates = extractTradingDates(singleDayCandles);
    expect(dates).toEqual(['2025-01-06']);
  });

  it('returns unique dates from candles spanning multiple days', () => {
    const dates = extractTradingDates(multiDayCandles);
    expect(dates).toEqual(['2025-01-06', '2025-01-07', '2025-01-08']);
  });

  it('returns dates sorted in ascending order even when candles are not sorted', () => {
    const unordered: Candle[] = [
      makeCandle(2025, 0, 8, 10, 0),
      makeCandle(2025, 0, 6, 10, 0),
      makeCandle(2025, 0, 7, 10, 0),
    ];
    const dates = extractTradingDates(unordered);
    expect(dates).toEqual(['2025-01-06', '2025-01-07', '2025-01-08']);
  });

  it('deduplicates when multiple candles fall on the same date', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 6, 9, 0),
      makeCandle(2025, 0, 6, 10, 0),
      makeCandle(2025, 0, 6, 11, 0),
      makeCandle(2025, 0, 6, 12, 0),
    ];
    const dates = extractTradingDates(candles);
    expect(dates).toHaveLength(1);
    expect(dates).toEqual(['2025-01-06']);
  });

  it('correctly handles a candle at midnight UTC (00:00:00)', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 6, 0, 0), // midnight belongs to Jan 6
    ];
    const dates = extractTradingDates(candles);
    expect(dates).toEqual(['2025-01-06']);
  });

  it('correctly handles a candle at 23:59 UTC', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 6, 23, 59),
    ];
    const dates = extractTradingDates(candles);
    expect(dates).toEqual(['2025-01-06']);
  });

  it('zero-pads single-digit months and days', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 1, 10, 0), // Jan 1
      makeCandle(2025, 8, 5, 10, 0), // Sep 5
    ];
    const dates = extractTradingDates(candles);
    expect(dates).toEqual(['2025-01-01', '2025-09-05']);
  });
});

// ---------------------------------------------------------------------------
// getCandlesForDate
// ---------------------------------------------------------------------------

describe('getCandlesForDate', () => {
  it('returns all candles for a given date', () => {
    const result = getCandlesForDate(multiDayCandles, '2025-01-06');
    expect(result).toHaveLength(3);
    result.forEach(c => {
      const d = new Date(c.time * 1000);
      expect(d.getUTCDate()).toBe(6);
    });
  });

  it('returns an empty array when no candles match the date', () => {
    const result = getCandlesForDate(multiDayCandles, '2025-01-09');
    expect(result).toEqual([]);
  });

  it('returns an empty array when candle array is empty', () => {
    const result = getCandlesForDate([], '2025-01-06');
    expect(result).toEqual([]);
  });

  it('includes a candle exactly at midnight UTC (start of day)', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 6, 0, 0), // 00:00:00 UTC
    ];
    const result = getCandlesForDate(candles, '2025-01-06');
    expect(result).toHaveLength(1);
  });

  it('includes a candle at 23:59:59 UTC (end of day)', () => {
    // 23:59 + 59 seconds = 86399 seconds into the day
    const almostMidnight: Candle = {
      time: Date.UTC(2025, 0, 6, 23, 59, 59) / 1000,
      open: 100,
      high: 105,
      low: 95,
      close: 102,
    };
    const result = getCandlesForDate([almostMidnight], '2025-01-06');
    expect(result).toHaveLength(1);
  });

  it('excludes a candle exactly at midnight of the next day', () => {
    const nextDayMidnight: Candle = {
      time: Date.UTC(2025, 0, 7, 0, 0, 0) / 1000,
      open: 100,
      high: 105,
      low: 95,
      close: 102,
    };
    const result = getCandlesForDate([nextDayMidnight], '2025-01-06');
    expect(result).toHaveLength(0);
  });

  it('correctly isolates one day from a multi-day dataset', () => {
    const jan7 = getCandlesForDate(multiDayCandles, '2025-01-07');
    expect(jan7).toHaveLength(2);
    jan7.forEach(c => {
      const d = new Date(c.time * 1000);
      expect(d.getUTCFullYear()).toBe(2025);
      expect(d.getUTCMonth()).toBe(0);
      expect(d.getUTCDate()).toBe(7);
    });

    const jan8 = getCandlesForDate(multiDayCandles, '2025-01-08');
    expect(jan8).toHaveLength(1);
  });

  it('preserves candle data (open, high, low, close, volume)', () => {
    const candles: Candle[] = [
      makeCandle(2025, 0, 6, 10, 0, {
        open: 150,
        high: 160,
        low: 140,
        close: 155,
        volume: 1000,
      }),
    ];
    const result = getCandlesForDate(candles, '2025-01-06');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      open: 150,
      high: 160,
      low: 140,
      close: 155,
      volume: 1000,
    });
  });
});
