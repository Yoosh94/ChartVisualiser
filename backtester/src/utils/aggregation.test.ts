// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aggregateCandles, candleSpan, tradingWeekIndex, TIMEFRAME_SECONDS } from './aggregation';
import type { Candle } from '../types';

/** Epoch seconds for a UTC wall-clock time. */
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const bar = (iso: string, price: number): Candle =>
  ({ time: at(iso), open: price, high: price + 1, low: price - 1, close: price, volume: 1 });
const WEEK = TIMEFRAME_SECONDS['1w'];
const DAY_START = 17;   // New York hour

// 2026-11-22 is a Sunday; 2026-11-27 the Friday after it.
describe('weekly buckets', () => {
  it('start at Sunday 12:00 UTC, not on the Thursday the epoch fell on', () => {
    expect(candleSpan(at('2026-11-25T10:00:00Z'), WEEK, DAY_START).start).toBe(at('2026-11-22T12:00:00Z'));
  });

  it("put the Sunday-evening FX open in the new week and Friday's close in the old one", () => {
    const fridayClose = tradingWeekIndex(at('2026-11-20T21:59:00Z'));
    const sundayOpen = tradingWeekIndex(at('2026-11-22T22:00:00Z'));

    expect(sundayOpen).toBe(fridayClose + 1);
    expect(tradingWeekIndex(at('2026-11-27T21:59:00Z'))).toBe(sundayOpen);
  });

  it('keep US Friday post-market, which runs past Saturday 00:00 UTC in winter, in its week', () => {
    expect(tradingWeekIndex(at('2026-11-28T00:59:00Z'))).toBe(tradingWeekIndex(at('2026-11-27T14:30:00Z')));
  });

  it('leave candles up to an hour on the clock, and cut longer ones from the trading day', () => {
    const t = at('2026-11-25T10:37:00Z');
    const start = (tf: '15m' | '1h' | '4h' | '1d') => candleSpan(t, TIMEFRAME_SECONDS[tf], DAY_START).start;

    expect(start('15m')).toBe(at('2026-11-25T10:30:00Z'));
    expect(start('1h')).toBe(at('2026-11-25T10:00:00Z'));
    expect(start('4h')).toBe(at('2026-11-25T10:00:00Z'));   // 05:00 New York, 12h into the day
    expect(start('1d')).toBe(at('2026-11-24T22:00:00Z'));
  });
});

describe("aggregateCandles '1w'", () => {
  it("builds one bar per trading week from that week's open, high, low and close", () => {
    const weeks = aggregateCandles([
      bar('2026-11-16T09:00:00Z', 100),   // Monday: week 1 opens
      bar('2026-11-18T09:00:00Z', 120),   // week 1 high
      bar('2026-11-20T21:59:00Z', 90),    // Friday: week 1 low and close
      bar('2026-11-22T22:00:00Z', 95),    // Sunday evening: week 2 opens
      bar('2026-11-27T21:59:00Z', 97),    // week 2 close
    ], '1w', DAY_START);

    expect(weeks).toHaveLength(2);
    expect(weeks[0]).toMatchObject({ time: at('2026-11-15T12:00:00Z'), open: 100, high: 121, low: 89, close: 90, volume: 3 });
    expect(weeks[1]).toMatchObject({ time: at('2026-11-22T12:00:00Z'), open: 95, high: 98, low: 94, close: 97, volume: 2 });
  });
});
