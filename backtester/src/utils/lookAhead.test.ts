import { describe, it, expect } from 'vitest';
import type { Candle, Trade } from '../types';
import { candleSpan } from './aggregation';
import { hasLaterPrices, lookEnd, lookLevels, lookUntilOf } from './lookAhead';
import { DEFAULT_DAY_START_HOUR } from './tradingDay';

const START = Date.UTC(2025, 0, 6, 10) / 1000;
const minute = (m: number): Candle => ({ time: START + m * 60, open: 1, high: 1, low: 1, close: 1 });
const candles = Array.from({ length: 200 }, (_, m) => minute(m));
const cut = (t: number) => candleSpan(t, 900, DEFAULT_DAY_START_HOUR).start;
const all = () => true;
const at = (m: number) => START + m * 60;

describe('lookEnd', () => {
  it('finishes the unfinished candle, then counts whole candles', () => {
    const first = lookEnd(candles, at(7), 5, cut, all);
    expect(first).toEqual({ until: at(90), complete: true });   // 10:00 finished, then 5 of 15 minutes
    expect(lookEnd(candles, first.until, 5, cut, all).until).toBe(at(165));
  });

  it('has nothing to finish when replay is at the end of a candle', () => {
    expect(lookEnd(candles, at(15), 5, cut, all).until).toBe(at(90));
  });

  it('counts only candles that exist, and only minutes that show', () => {
    const gappy = candles.filter(c => c.time < at(15) || c.time >= at(60));
    expect(lookEnd(gappy, at(15), 2, cut, all).until).toBe(at(90));
    expect(lookEnd(candles, at(15), 2, cut, c => c.time >= at(60)).until).toBe(at(90));
  });

  it('says when later minutes could still belong to these candles', () => {
    expect(lookEnd(candles, at(180), 5, cut, all)).toEqual({ until: at(200), complete: false });
    expect(lookEnd(candles, at(15), 5, cut, all, at(40))).toEqual({ until: at(40), complete: false });
  });
});

describe('hasLaterPrices', () => {
  it('is false at the last price of the data', () => {
    expect(hasLaterPrices(candles, at(200), all)).toBe(false);
    expect(hasLaterPrices(candles, at(199), all)).toBe(true);
  });

  it('is true while a later year is still to be loaded', () => {
    expect(hasLaterPrices(candles, at(200), all, [2025, 2026], { 2025: [] })).toBe(true);
    expect(hasLaterPrices(candles, at(200), all, [2024, 2025], { 2025: [] })).toBe(false);
  });
});

describe('lookUntilOf', () => {
  const look = { promptId: 3, until: 100 };
  const prompt = (id: number) => ({ id, uid: 't', at: 0, kind: 'exit' as const });

  it('holds only while its own note is the one asked for', () => {
    expect(lookUntilOf({ look, notePrompts: [prompt(3)] })).toBe(100);
    expect(lookUntilOf({ look, notePrompts: [prompt(4)] })).toBeNull();
    expect(lookUntilOf({ look, notePrompts: [] })).toBeNull();
  });
});

describe('lookLevels', () => {
  const trade = (second: number) => ({
    uid: 't', direction: 'long', status: 'closed', entryPrice: 100, stopLoss: 90, takeProfit: 130, legs: [],
    actions: [
      { type: 'filled', time: at(0), price: 100, size: 1, stop: 90, risk: 1 },
      { type: 'added', time: at(1), price: 105, size: 1, stop: second, risk: 1, own: second !== 90 },
      { type: 'closed', time: at(2), price: 90, size: 1 },
    ],
  }) as unknown as Trade;

  it('gives a closed trade its stop, and each entry\'s when they differ', () => {
    expect(lookLevels(trade(90))).toEqual({ entry: 100, stops: [{ price: 90 }], target: 130 });
    expect(lookLevels(trade(95)).stops).toEqual([{ price: 90, entry: 0 }, { price: 95, entry: 1 }]);
  });
});
