// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aggregateCandles } from './aggregation';
import { chartAxis } from './chartAxis';
import { dayStartHourFor } from './tradingDay';
import type { Candle, Timeframe } from '../types';

const at = (iso: string) => Date.parse(iso) / 1000;
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16);

/** A flat minute candle for every minute from `from` up to `to`. */
const minutes = (from: string, to: string): Candle[] => {
  const out: Candle[] = [];
  for (let t = at(from); t < at(to); t += 60) out.push({ time: t, open: 1, high: 1, low: 1, close: 1 });
  return out;
};
const starts = (candles: Candle[], timeframe: Timeframe, symbol: string) =>
  aggregateCandles(candles, timeframe, dayStartHourFor(symbol)).map(c => iso(c.time));

// Expected times were read from TradingView (OANDA:XAUUSD, OANDA:EURUSD, OANDA:USDJPY, the
// OANDA indices and NASDAQ:TSLA with extended hours) on 2026-12-25.
describe('candles start when TradingView starts them', () => {
  it('EURUSD across the New York clock change of 3 November 2024', () => {
    const fx = [...minutes('2024-10-31T21:00:00Z', '2024-11-01T21:00:00Z'), ...minutes('2024-11-03T22:00:00Z', '2024-11-04T22:00:00Z')];

    expect(starts(fx, '4h', 'EURUSD_DUKA')).toEqual([
      '2024-10-31T21:00', '2024-11-01T01:00', '2024-11-01T05:00', '2024-11-01T09:00', '2024-11-01T13:00', '2024-11-01T17:00',
      '2024-11-03T22:00', '2024-11-04T02:00', '2024-11-04T06:00', '2024-11-04T10:00', '2024-11-04T14:00', '2024-11-04T18:00',
    ]);
    expect(starts(fx, '1d', 'EURUSD_DUKA')).toEqual(['2024-10-31T21:00', '2024-11-03T22:00']);
  });

  it('USDJPY across the New York clock change of 10 March 2024', () => {
    const fx = [...minutes('2024-03-07T22:00:00Z', '2024-03-08T22:00:00Z'), ...minutes('2024-03-10T21:00:00Z', '2024-03-11T21:00:00Z')];

    expect(starts(fx, '4h', 'USDJPY_DUKA')).toEqual([
      '2024-03-07T22:00', '2024-03-08T02:00', '2024-03-08T06:00', '2024-03-08T10:00', '2024-03-08T14:00', '2024-03-08T18:00',
      '2024-03-10T21:00', '2024-03-11T01:00', '2024-03-11T05:00', '2024-03-11T09:00', '2024-03-11T13:00', '2024-03-11T17:00',
    ]);
    expect(starts(fx, '1d', 'USDJPY_DUKA')).toEqual(['2024-03-07T22:00', '2024-03-10T21:00']);
  });

  it('gold, whose first 4h candle starts at 17:00 New York although trading restarts at 18:00', () => {
    const gold = minutes('2024-11-03T23:00:00Z', '2024-11-04T07:00:00Z');

    expect(starts(gold, '4h', 'GOLD_DUKA')).toEqual(['2024-11-03T22:00', '2024-11-04T02:00', '2024-11-04T06:00']);
  });

  it('the OANDA indices, on both sides of the New York clock change', () => {
    const index = [...minutes('2024-10-31T22:00:00Z', '2024-11-01T03:00:00Z'), ...minutes('2024-11-03T23:00:00Z', '2024-11-04T04:00:00Z')];

    for (const symbol of ['JP225_DUKA', 'SPX500_DUKA', 'NAS100_DUKA', 'DOW30_DUKA']) {
      expect(starts(index, '4h', symbol)).toEqual(['2024-10-31T21:00', '2024-11-01T01:00', '2024-11-03T22:00', '2024-11-04T02:00']);
    }
  });

  it('TSLA, whose day starts at 04:00 New York', () => {
    const tsla = [...minutes('2024-11-01T08:00:00Z', '2024-11-02T00:00:00Z'), ...minutes('2024-11-04T09:00:00Z', '2024-11-05T01:00:00Z')];

    expect(starts(tsla, '4h', 'TSLA_IB')).toEqual([
      '2024-11-01T08:00', '2024-11-01T12:00', '2024-11-01T16:00', '2024-11-01T20:00',
      '2024-11-04T09:00', '2024-11-04T13:00', '2024-11-04T17:00', '2024-11-04T21:00',
    ]);
    expect(starts(tsla, '1d', 'TSLA_IB')).toEqual(['2024-11-01T08:00', '2024-11-04T09:00']);
  });
});

describe('chart axis', () => {
  const gold = dayStartHourFor('GOLD_DUKA');

  it('shows 4h candles before and after a Sydney clock change at their own local times', () => {
    const axis = chartAxis('Australia/Sydney', '4h', gold);
    const shown = ['2024-10-03T21:00:00Z', '2024-10-04T01:00:00Z', '2024-10-04T05:00:00Z', '2024-10-06T21:00:00Z', '2024-10-07T01:00:00Z', '2024-10-07T05:00:00Z']
      .map(t => iso(axis.toAxis(at(t))));

    expect(shown).toEqual([
      '2024-10-04T07:00', '2024-10-04T11:00', '2024-10-04T15:00',
      '2024-10-07T08:00', '2024-10-07T12:00', '2024-10-07T16:00',
    ]);
  });

  it('dates a daily candle by its trading day in every zone', () => {
    for (const zone of ['Australia/Sydney', 'Europe/London', 'America/New_York']) {
      const axis = chartAxis(zone, '1d', gold);
      expect(iso(axis.toAxis(at('2024-11-03T22:00:00Z')))).toBe('2024-11-04T00:00');
      expect(iso(axis.toAxis(at('2024-10-31T21:00:00Z')))).toBe('2024-11-01T00:00');
    }
    expect(iso(chartAxis('UTC', '1d', dayStartHourFor('TSLA_IB')).toAxis(at('2024-11-04T09:00:00Z')))).toBe('2024-11-04T00:00');
  });

  it('gives back the stored time of anything drawn, on every kind of chart', () => {
    for (const timeframe of ['1m', '4h', '1d', '1w'] as const) {
      for (const hour of [17, 4]) {
        const axis = chartAxis('Australia/Sydney', timeframe, hour);
        for (const t of ['2024-10-04T01:23:00Z', '2024-10-06T21:00:00Z', '2024-11-01T20:59:00Z', '2024-11-03T22:00:00Z', '2024-03-08T21:59:00Z']) {
          expect(axis.toUtc(axis.toAxis(at(t)))).toBe(at(t));
        }
      }
    }
  });
});
