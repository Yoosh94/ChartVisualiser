// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { nextTradingWeekday, tradingDatesIn } from './tradingDates';
import type { Candle } from '../types';

const minutes = (from: string, to: string): Candle[] => {
  const start = Date.parse(from) / 1000;
  return Array.from({ length: (Date.parse(to) / 1000 - start) / 60 }, (_, i) => ({ time: start + i * 60, open: 1, high: 1, low: 1, close: 1 }));
};
// Tokyo days around the weekend of 2-3 November 2024, and the same prices as candles.
const tokyo = ['2024-11-01', '2024-11-02', '2024-11-04', '2024-11-05'];
const candles = [...minutes('2024-10-31T22:00:00Z', '2024-11-01T21:00:00Z'), ...minutes('2024-11-03T22:00:00Z', '2024-11-05T14:00:00Z')];

describe('tradingDatesIn', () => {
  it.each([
    ['America/New_York', ['2024-10-31', '2024-11-01', '2024-11-03', '2024-11-04', '2024-11-05']],
    ['Australia/Sydney', ['2024-11-01', '2024-11-02', '2024-11-04', '2024-11-05', '2024-11-06']],
    ['Asia/Tokyo', tokyo],
  ])('lists the days with prices in %s, before and after the year loads', (zone, expected) => {
    expect(tradingDatesIn(tokyo, { 2024: candles }, zone)).toEqual(expected);
    expect(tradingDatesIn(tokyo, {}, zone)).toEqual(expected);
  });
});

describe('nextTradingWeekday', () => {
  it('goes from Friday or a weekend day to Monday', () => {
    const dates = ['2024-11-01', '2024-11-02', '2024-11-03', '2024-11-04'];
    expect(nextTradingWeekday(dates, '2024-11-01')).toBe('2024-11-04');
    expect(nextTradingWeekday(dates, '2024-11-03')).toBe('2024-11-04');
    expect(nextTradingWeekday(dates, '2024-11-04')).toBeUndefined();
  });
});
