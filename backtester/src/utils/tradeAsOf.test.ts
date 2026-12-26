import { describe, expect, it } from 'vitest';
import type { Candle, Trade } from '../types';
import { raisedPotentialMaxRR, screenshotsEnd } from './tradeAsOf';

const at = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const candle = (time: number, high = 100.5): Candle => ({ time, open: 100, high, low: 99.5, close: 100 });

describe('raisedPotentialMaxRR', () => {
  // A daily or weekly candle's start is stored as the entry time, and no minute may start there.
  const trade = {
    status: 'closed', direction: 'long', entryPrice: 100, stopLoss: 99, initialStopLoss: 99, legs: [],
    entryTime: at('2024-11-03T22:00:00'), exitTime: at('2024-11-04T10:00:00'),
  } as unknown as Trade;
  const candles = [candle(at('2024-11-04T09:00:00')), candle(trade.exitTime!, 103)];
  const raised = (prices: Candle[], entryTime = trade.entryTime) => raisedPotentialMaxRR(
    [{ ...trade, entryTime }], prices, at('2024-11-04T09:00:00'), at('2024-11-04T11:00:00'), 'Europe/London');

  it('counts a trade whose entry time has no candle', () => {
    expect(raised(candles).map(t => t.potentialMaxRR)).toEqual([3]);
  });

  it('waits while a year the trade ran through is not loaded', () => {
    expect(raised(candles, at('2022-06-01T00:00:00'))).toEqual([]);
    expect(raised([candle(at('2022-06-01T00:00:00')), ...candles], at('2022-06-01T00:00:00'))).toEqual([]);
  });
});

describe('screenshotsEnd of an older screenshot', () => {
  const exit = at('2024-11-04T10:00:00');
  const candles = [candle(exit), candle(exit + 60)];

  it('is no later than the last price the instrument has', () => {
    expect(screenshotsEnd({}, exit, candles, 2024)).toBe(exit + 120);
  });

  it('still waits a day while later prices are not loaded', () => {
    expect(screenshotsEnd({}, exit, candles, 2025)).toBe(Infinity);
  });
});
